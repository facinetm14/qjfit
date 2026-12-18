import { ScoreMatchCandidatesUseCase } from "./score-match-candidates.usecase.js";
import { ScoringProviderOverloadedError, type ScoringProviderPort } from "../ports/scoring-provider.port.js";
import type { ScoringCallDecision, ScoringCapacityPort } from "../ports/scoring-availability.port.js";
import type { EmbeddingProviderPort } from "../ports/embedding-provider.port.js";
import type { LoggerPort } from "@shared/application/ports/logger.port.js";
import type { CvContext } from "@cv/domain/cv-context.entity.js";
import { extractCvContext } from "@cv/domain/extract-cv-context.js";
import type { Job } from "@jobs/domain/job.entity.js";
import type { ScoreResult } from "../../domain/score.entity.js";
import { StubEmbeddingProviderAdapter } from "../../infrastructure/adapters/output/embedding/stub-embedding-provider.adapter.js";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildCvContext(overrides: Partial<CvContext> = {}): CvContext {
  return {
    targetRole: null,
    techStack: ["TypeScript"],
    seniority: null,
    location: null,
    excludedKeywords: [],
    contractTypes: [],
    salaryFloor: null,
    ...overrides,
  };
}

function buildJob(overrides: Partial<Job> = {}): Job {
  return {
    id: "job-1",
    title: "Backend Engineer",
    company: "Acme",
    location: "Paris",
    contractType: "CDI",
    remotePolicy: "Full",
    description: "Build APIs using TypeScript.",
    url: "https://example.com/job-1",
    source: "france-travail",
    sourceJobId: "FT-1",
    dedupKey: "dedup-1",
    fetchedAt: new Date("2026-07-20T00:00:00.000Z"),
    ...overrides,
  };
}

function buildScoreResult(jobId: string, overrides: Partial<ScoreResult> = {}): ScoreResult {
  return {
    jobId,
    score: 80,
    summary: "Good match",
    matchReasons: ["TypeScript"],
    missingSkills: [],
    seniorityFit: "good",
    redFlags: [],
    rawResponse: {},
    ...overrides,
  };
}

class FakeLogger implements LoggerPort {
  errors: Array<{ context: Record<string, unknown>; message: string }> = [];

  error(context: Record<string, unknown>, message: string): void {
    this.errors.push({ context, message });
  }
}

// None of these tests state a CV targetRole, so the role gate never fires
// and this fake's embed() is never actually called — it exists only to
// satisfy the constructor's dependency.
const embeddingProvider: EmbeddingProviderPort = {
  embed: async () => [],
};

// A batch size larger than every test's job count, so tests unrelated to
// batching/concurrency behave as if everything is sent in one call.
const SINGLE_BATCH_OPTIONS = {
  candidateLimit: 50,
  decayDays: 14,
  roleSimilarityThreshold: 0.25,
  batchSize: 50,
};

function makeCapacity(decide: () => ScoringCallDecision) {
  return {
    inspect: async () => ({ status: "available" as const }),
    acquire: jest.fn(async (_input: Parameters<ScoringCapacityPort["acquire"]>[0]) => decide()),
    overload: jest.fn(async (_retryAfter: string | null) => true),
    finishProbe: jest.fn(async (_id: string, _validScores: number): Promise<boolean> => true),
  } satisfies ScoringCapacityPort;
}

describe("ScoreMatchCandidatesUseCase", () => {
  const now = new Date("2026-07-24T00:00:00.000Z");

  it("does not reserve empty batches and does not send anything when capacity refuses", async () => {
    const capacity = makeCapacity(() => ({ allowed: false, availability: { status: "reserved", retryAt: now.getTime() + 60_000 } }));
    const provider = { scoreBatch: jest.fn(async () => []) };
    const scorer = new ScoreMatchCandidatesUseCase(
      provider, embeddingProvider, new FakeLogger(), { ...SINGLE_BATCH_OPTIONS, enforceCapacity: true }, capacity,
    );
    const cv = { cvContext: buildCvContext(), cvMarkdown: "CV fictif TypeScript", now };
    await scorer.execute({ ...cv, jobs: [] });
    expect(capacity.acquire).not.toHaveBeenCalled();
    const response = await scorer.execute({ ...cv, jobs: [buildJob()] });
    expect(capacity.acquire).toHaveBeenCalledTimes(1);
    expect(provider.scoreBatch).not.toHaveBeenCalled();
    expect(response).toMatchObject({ capacityBlocked: true, report: { eligible: 1, sent: 0, evaluated: 0 } });
  });

  it("reports only sent offers and preserves a partial ranking when a second batch cannot be admitted", async () => {
    let calls = 0;
    const capacity = makeCapacity(() => ++calls === 1 ? { allowed: true }
      : { allowed: false, availability: { status: "checking", probeAvailable: false } });
    const provider = { scoreBatch: jest.fn(async (_cv: string, jobs: readonly Job[]) => jobs.map((job) => buildScoreResult(job.id))) };
    const scorer = new ScoreMatchCandidatesUseCase(
      provider, embeddingProvider, new FakeLogger(),
      { ...SINGLE_BATCH_OPTIONS, batchSize: 1, enforceCapacity: true }, capacity,
    );
    const response = await scorer.execute({
      cvContext: buildCvContext(), cvMarkdown: "CV fictif TypeScript",
      jobs: [buildJob(), buildJob({ id: "job-2" })], now,
    });
    expect(provider.scoreBatch).toHaveBeenCalledTimes(1);
    expect(response).toMatchObject({ capacityBlocked: true, report: { eligible: 2, sent: 1, evaluated: 1 } });
  });

  it("drops stale probe scores instead of publishing them in a visitor ranking", async () => {
    const capacity = makeCapacity(() => ({ allowed: true, probeId: "obsolete-probe" }));
    capacity.finishProbe.mockResolvedValue(false);
    const provider = { scoreBatch: jest.fn(async () => [buildScoreResult("job-1")]) };
    const scorer = new ScoreMatchCandidatesUseCase(
      provider, embeddingProvider, new FakeLogger(), { ...SINGLE_BATCH_OPTIONS, enforceCapacity: true }, capacity,
    );
    const result = await scorer.execute({ cvContext: buildCvContext(), cvMarkdown: "CV fictif TypeScript", jobs: [buildJob()], now });
    expect(result).toMatchObject({ results: [], report: { eligible: 1, sent: 1, evaluated: 0 } });
  });

  it.each([true, false])("finishes a probe with only real accepted results (with a matching result: %s)", async (valid) => {
    const capacity = makeCapacity(() => ({ allowed: true, probeId: "probe-1" }));
    const provider = {
      scoreBatch: jest.fn(async () => [
        { score: 99 }, buildScoreResult("not-in-batch"), ...(valid ? [buildScoreResult("job-1")] : []),
      ]),
    };
    const scorer = new ScoreMatchCandidatesUseCase(
      provider, embeddingProvider, new FakeLogger(), { ...SINGLE_BATCH_OPTIONS, enforceCapacity: true }, capacity,
    );
    await scorer.execute({ cvContext: buildCvContext(), cvMarkdown: "CV fictif TypeScript", jobs: [buildJob()], now });
    expect(capacity.finishProbe).toHaveBeenCalledWith("probe-1", valid ? 1 : 0);
  });

  it.each([[429, "120"], [503, null]] as const)(
    "reopens global suspension on provider %i using the supplied delay",
    async (status, retryAfter) => {
      const capacity = makeCapacity(() => ({ allowed: true, probeId: "probe-1" }));
      const provider = { scoreBatch: jest.fn(async () => { throw new ScoringProviderOverloadedError(status, retryAfter); }) };
      const scorer = new ScoreMatchCandidatesUseCase(
        provider, embeddingProvider, new FakeLogger(), { ...SINGLE_BATCH_OPTIONS, enforceCapacity: true }, capacity,
      );
      const response = await scorer.execute({ cvContext: buildCvContext(), cvMarkdown: "CV fictif TypeScript", jobs: [buildJob()], now });
      expect(capacity.overload).toHaveBeenCalledWith(retryAfter, "probe-1");
      expect(capacity.finishProbe).not.toHaveBeenCalled();
      expect(response.report).toEqual({ eligible: 1, sent: 1, evaluated: 0 });
    },
  );

  it("caps 500 collected offers at one 50-offer scoring request by default", async () => {
    const batches: string[][] = [];
    const provider: ScoringProviderPort = {
      scoreBatch: async (_cv, jobs) => {
        batches.push(jobs.map((job) => job.id));
        return jobs.map((job) => buildScoreResult(job.id));
      },
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      provider, embeddingProvider, new FakeLogger(), SINGLE_BATCH_OPTIONS,
    );
    const jobs = Array.from({ length: 500 }, (_, i) => buildJob({
      id: i % 5 === 0 ? "irrelevant-" + i : "relevant-" + i,
      ...(i % 5 === 0 ? { description: "Build APIs using Ruby." } : {}),
    }));
    await useCase.execute({
      cvContext: buildCvContext({ techStack: ["TypeScript"] }),
      cvMarkdown: "Fictional TypeScript developer",
      jobs,
      now,
    });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(50);
    expect(batches[0]?.every((id) => id.startsWith("relevant-"))).toBe(true);
  });

  it("only scores jobs that pass the relevance pre-filter", async () => {
    const relevant = buildJob({ id: "relevant" });
    const irrelevant = buildJob({ id: "irrelevant", description: "Build APIs using Ruby." });
    const scored: string[] = [];
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async (cvMarkdown, jobs) => {
        scored.push(...jobs.map((job) => job.id));
        return jobs.map((job) => buildScoreResult(job.id));
      },
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      new FakeLogger(),
      SINGLE_BATCH_OPTIONS,
    );

    await useCase.execute({
      cvContext: buildCvContext({ techStack: ["TypeScript"] }),
      cvMarkdown: "## EXPERIENCE\n\n- TypeScript",
      jobs: [relevant, irrelevant],
      now,
    });

    expect(scored).toEqual(["relevant"]);
  });

  it.each([
    ["Votre mission : développer des API en Python.", "Recruteur IT", "Recruter des développeurs Python backend."],
    ["Votre mission : développer des API en Python.", "Recruteur IT", "Vos missions : recruter et évaluer des développeurs Python."],
    ["Votre mission : développer des API en Python.", "Recruteur IT - Développeurs Python", "Vos missions : recruter des développeurs Python."],
    ["Votre mission : développer des API en Python.", "Recruteur IT - Développeurs Python", "Vos missions : recruter et évaluer des candidats. Profil recherché : expérience de développeur backend Python."],
    ["Vos principales missions seront : développer des API en Python.", "Recruteur IT", "Recruter des développeurs Python."],
    ["Vos missions : développer des API.\nCompétences requises : Python.", "Recruteur IT", "Recruter des développeurs Python."],
    ["Vos missions : recruter des développeurs Python. Maintenir les API en Python.", "Recruteur IT", "Recruter des développeurs Python."],
    ["Vos missions : maintenir des API et recruter des développeurs. Compétences requises : Python.", "Recruteur IT", "Recruter des développeurs Python."],
    ["Votre mission : concevoir des APIs en Python.", "Recruteur IT - Développeurs Python", "Vos missions : évaluer des développeurs Python backend en entretien."],
    ["Vos missions : recruter des développeurs et maintenir des API en Python.", "Recruteur IT", "Recruter des développeurs Python."],
  ])("selects the work the hire would do before sending offers to scoring (%s, %s, %s)", async (duties, recruiterTitle, recruiterDuties) => {
    const consultant = buildJob({
      id: "consultant",
      title: "Consultant technique",
      description: duties,
    });
    const recruiter = buildJob({
      id: "recruiter",
      title: recruiterTitle,
      description: recruiterDuties,
    });
    const analyst = buildJob({
      id: "analyst",
      title: "Analyste financier",
      description: "Votre mission : développer des tableaux de suivi financiers en Python.",
    });
    const scoreBatch = jest.fn(async (_cvMarkdown: string, _jobs: readonly Job[]) => []);
    const useCase = new ScoreMatchCandidatesUseCase(
      { scoreBatch },
      new StubEmbeddingProviderAdapter(),
      new FakeLogger(),
      SINGLE_BATCH_OPTIONS,
    );

    const cvMarkdown = "Développeur backend Python\n\nCompétences : Python, Django";
    await useCase.execute({
      cvContext: extractCvContext(cvMarkdown),
      cvMarkdown,
      jobs: [recruiter, analyst, consultant],
      now,
    });

    expect(scoreBatch).toHaveBeenCalledTimes(1);
    expect(scoreBatch.mock.calls[0]?.[1].map((job) => job.id)).toEqual(["consultant"]);
  });

  it("applies the recency tiebreak, scoring only the top N relevant candidates", async () => {
    const jobs = [
      buildJob({ id: "oldest", fetchedAt: new Date("2026-01-01T00:00:00.000Z") }),
      buildJob({ id: "newest", fetchedAt: new Date("2026-03-01T00:00:00.000Z") }),
      buildJob({ id: "middle", fetchedAt: new Date("2026-02-01T00:00:00.000Z") }),
    ];
    const scored: string[] = [];
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async (cvMarkdown, batch) => {
        scored.push(...batch.map((job) => job.id));
        return batch.map((job) => buildScoreResult(job.id));
      },
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      new FakeLogger(),
      { ...SINGLE_BATCH_OPTIONS, candidateLimit: 2 },
    );

    await useCase.execute({ cvContext: buildCvContext(), cvMarkdown: "## EXPERIENCE", jobs, now });

    expect(scored.sort()).toEqual(["middle", "newest"]);
  });

  it.each([
    ["", "Python requis."],
    ["Intitulé : Backend Engineer. Employeur : Acme. Lieu : Paris.", "Python requis."],
    ["Missions :\nProfil recherché :", "Vos principales missions :\n- Migration des API internes"],
    ["Vos missions :\nSalaire selon expérience.", "Python requis."],
    ["Vos missions :\nCDI à Paris.", "Python requis."],
    ["La mission d’Acme est de rendre la mobilité accessible à tous. CDI à Paris.", "Deux ans d’expérience minimum."],
  ])("excludes offers without duties or requirements before applying the candidate limit (%j)", async (description, requirements) => {
    const incomplete = buildJob({ id: "incomplete", description });
    const eligible = buildJob({
      id: "eligible",
      description: requirements,
      fetchedAt: new Date("2026-07-19T00:00:00.000Z"),
    });
    const scoreBatch = jest.fn(async (_cvMarkdown: string, jobs: readonly Job[]) =>
      jobs.map((job) => buildScoreResult(job.id)),
    );
    const useCase = new ScoreMatchCandidatesUseCase(
      { scoreBatch },
      embeddingProvider,
      new FakeLogger(),
      { ...SINGLE_BATCH_OPTIONS, candidateLimit: 1 },
    );

    const { results } = await useCase.execute({
      cvContext: buildCvContext({ targetRole: "Backend Engineer", techStack: [] }),
      cvMarkdown: "Backend Engineer",
      jobs: [incomplete, eligible],
      now,
    });

    expect(results.map(({ job }) => job.id)).toEqual(["eligible"]);
  });

  it("sends every candidate job's CV payload once per batch, batched per the configured size", async () => {
    const jobs = Array.from({ length: 5 }, (_, i) => buildJob({ id: `job-${i}` }));
    const batchesReceived: string[][] = [];
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async (cvMarkdown, batch) => {
        batchesReceived.push(batch.map((job) => job.id));
        return batch.map((job) => buildScoreResult(job.id));
      },
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      new FakeLogger(),
      { ...SINGLE_BATCH_OPTIONS, batchSize: 2 },
    );

    await useCase.execute({ cvContext: buildCvContext(), cvMarkdown: "## EXPERIENCE", jobs, now });

    expect(batchesReceived).toEqual([
      ["job-0", "job-1"],
      ["job-2", "job-3"],
      ["job-4"],
    ]);
  });

  it("never runs more than 5 scoring batches concurrently", async () => {
    const jobs = Array.from({ length: 20 }, (_, i) => buildJob({ id: `job-${i}` }));
    let concurrent = 0;
    let peakConcurrent = 0;
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async (cvMarkdown, batch) => {
        concurrent += 1;
        peakConcurrent = Math.max(peakConcurrent, concurrent);
        await delay(10);
        concurrent -= 1;
        return batch.map((job) => buildScoreResult(job.id));
      },
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      new FakeLogger(),
      { ...SINGLE_BATCH_OPTIONS, batchSize: 2 },
    );

    await useCase.execute({ cvContext: buildCvContext(), cvMarkdown: "## EXPERIENCE", jobs, now });

    expect(peakConcurrent).toBeLessThanOrEqual(5);
    expect(peakConcurrent).toBeGreaterThan(1);
  });

  it("drops every job in a batch whose scoring call itself fails, logging once for the whole batch", async () => {
    const good = buildJob({ id: "good" });
    const bad = buildJob({ id: "bad" });
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async () => {
        throw new Error("Maintenu trois API en TypeScript.");
      },
    };
    const logger = new FakeLogger();
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      logger,
      SINGLE_BATCH_OPTIONS,
    );

    const { results } = await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: "Maintenu trois API en TypeScript.",
      jobs: [good, bad],
      now,
    });

    expect(results).toEqual([]);
    expect(logger.errors).toHaveLength(1);
    expect(logger.errors[0]?.context).toEqual({
      code: "scoring_batch_failed",
      jobIds: ["good", "bad"],
    });
  });

  it("drops only the malformed item from a batch response, keeping the rest of the batch", async () => {
    const good = buildJob({ id: "good" });
    const bad = buildJob({ id: "bad" });
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async () => [
        buildScoreResult("good"),
        { jobId: "bad", score: "not-a-number", summary: "Maintenu trois API en TypeScript." },
      ],
    };
    const logger = new FakeLogger();
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      logger,
      SINGLE_BATCH_OPTIONS,
    );

    const { results } = await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: "Maintenu trois API en TypeScript.",
      jobs: [good, bad],
      now,
    });

    expect(results.map((r) => r.job.id)).toEqual(["good"]);
    expect(logger.errors).toHaveLength(1);
    expect(logger.errors[0]?.message).toMatch(/malformed/i);
    expect(logger.errors[0]?.context).toEqual({
      code: "malformed_score",
      jobIds: ["good", "bad"],
    });
  });

  it("drops a valid-looking result whose jobId doesn't match any job in its batch", async () => {
    const job = buildJob({ id: "job-1" });
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async () => [buildScoreResult("Maintenu trois API en TypeScript.")],
    };
    const logger = new FakeLogger();
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      logger,
      SINGLE_BATCH_OPTIONS,
    );

    const { results } = await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: "Maintenu trois API en TypeScript.",
      jobs: [job],
      now,
    });

    expect(results).toEqual([]);
    expect(logger.errors).toHaveLength(1);
    expect(logger.errors[0]?.context).toEqual({
      code: "score_job_mismatch",
      jobIds: ["job-1"],
    });
  });

  it("preserves a clear relevance lead over a newer weaker match", async () => {
    const recentLowScore = buildJob({
      id: "recent-low",
      fetchedAt: new Date("2026-07-23T00:00:00.000Z"),
    });
    const oldHighScore = buildJob({
      id: "old-high",
      fetchedAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async (cvMarkdown, batch) =>
        batch.map((job) => buildScoreResult(job.id, { score: job.id === "recent-low" ? 40 : 90 })),
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      new FakeLogger(),
      SINGLE_BATCH_OPTIONS,
    );

    const { results } = await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: "## EXPERIENCE",
      jobs: [oldHighScore, recentLowScore],
      now,
    });

    expect(results.map((r) => r.job.id)).toEqual(["old-high", "recent-low"]);
    expect(results[0]?.rankingScore).toBeGreaterThan(results[1]?.rankingScore ?? 0);
  });

  it("invokes the scoring provider with the anonymized markdown CV, not just the jobs", async () => {
    const job = buildJob();
    const receivedCvMarkdowns: string[] = [];
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async (cvMarkdown, batch) => {
        receivedCvMarkdowns.push(cvMarkdown);
        return batch.map((scoredJob) => buildScoreResult(scoredJob.id));
      },
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      new FakeLogger(),
      SINGLE_BATCH_OPTIONS,
    );

    await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: "## EXPERIENCE\n\n- 5 years of backend work",
      jobs: [job],
      now,
    });

    expect(receivedCvMarkdowns).toEqual(["## EXPERIENCE\n\n- 5 years of backend work"]);
  });

  it("recognizes eight documented direct years without penalizing a two-year minimum and retains unknown-level offers", async () => {
    const cvMarkdown = [
      "## Expériences professionnelles",
      "### Développeuse backend — Alternance, janvier 2017 – décembre 2020",
      "### Ingénieure backend — CDI, janvier 2021 – décembre 2024",
    ].join("\n");
    const jobs = [
      buildJob({ id: "minimum", description: "Missions : Développer une API TypeScript. Au moins 2 ans d’expérience." }),
      buildJob({ id: "unknown", description: "Missions : Développer une API TypeScript. Niveau senior." }),
    ];
    const provider: ScoringProviderPort = {
      scoreBatch: jest.fn(async (_cv: string, candidates: readonly Job[]) => candidates.map(job =>
        buildScoreResult(job.id, { score: 88, seniorityFit: "over-qualified" }),
      )),
    };
    const useCase = new ScoreMatchCandidatesUseCase(provider, embeddingProvider, new FakeLogger(), SINGLE_BATCH_OPTIONS);
    const result = await useCase.execute({
      cvContext: buildCvContext({ targetRole: "Backend Engineer" }), cvMarkdown, jobs, now,
    });
    const results = new Map(result.results.map(entry => [entry.job.id, entry]));
    expect(results.get("minimum")).toMatchObject({ score: 88, seniorityFit: "good" });
    expect(results.get("minimum")?.summary).toContain("96 mois");
    expect(results.get("unknown")).toMatchObject({ score: 88, seniorityFit: "unknown" });
    expect(results.get("unknown")?.summary).toContain("niveau d’expérience non précisé");
    expect(provider.scoreBatch).toHaveBeenCalledWith(cvMarkdown, expect.any(Array), {
      targetRole: "Backend Engineer",
      documentedExperience: { directMonths: 96, adjacentMonths: null, hasPersonalProjectEvidence: false },
    });
  });

  it("keeps eight adjacent years separate and applies a bounded bonus before the knockout", async () => {
    const cvMarkdown = [
      "## Expériences professionnelles",
      "### Backend Engineer, 2024-01 – 2024-12",
      "### Data Engineer, 2016-01 – 2023-12",
    ].join("\n");
    const common = "Missions : Développer une API TypeScript. Au moins 2 ans d’expérience.";
    const requirement = "Certification C1 obligatoire.";
    const jobs = [
      buildJob({ id: "bonus", description: common }),
      buildJob({ id: "capped", description: common + "\n" + requirement }),
    ];
    const provider: ScoringProviderPort = {
      scoreBatch: async (_cv, candidates) => candidates.map(job => buildScoreResult(job.id, {
        score: job.id === "capped" ? 74 : 70,
        adjacentExperienceBonus: 10,
        ...(job.id === "capped" ? { knockoutGaps: [{ qualification: "Certification C1", jobExcerpt: requirement }] } : {}),
      })),
    };
    const result = await new ScoreMatchCandidatesUseCase(
      provider, embeddingProvider, new FakeLogger(), SINGLE_BATCH_OPTIONS,
    ).execute({ cvContext: buildCvContext({ targetRole: "Backend Engineer" }), cvMarkdown, jobs, now });
    const results = new Map(result.results.map(entry => [entry.job.id, entry]));
    expect(results.get("bonus")).toMatchObject({ score: 73, seniorityFit: "under-qualified" });
    expect(results.get("bonus")?.summary).toContain("directe documentée : 12 mois");
    expect(results.get("capped")).toMatchObject({
      score: 74,
      missingSkills: ["Exigence éliminatoire non confirmée : Certification C1."],
    });
  });

  it("keeps a job with an evidenced knockout at 74 after its verified optional bonus", async () => {
    const cvMarkdown = "Développement TypeScript.\nMise en service de Terraform.";
    const knockout = "Certification C1 obligatoire pour le site principal.\nOu équivalence reconnue si le client l’accepte.";
    const optional = "Terraform est un plus.";
    const job = buildJob({
      description: "Missions : Développer des API TypeScript.\n" + knockout + "\n" + optional,
    });
    const provider: ScoringProviderPort = {
      scoreBatch: async () => [buildScoreResult(job.id, {
        score: 74,
        missingSkills: ["Terraform", "Certification C1"],
        knockoutGaps: [{ qualification: "Certification C1", jobExcerpt: knockout }],
        optionalQualifications: [{ qualification: "Terraform", jobExcerpt: optional }],
        skillEvidence: [{ skill: "Terraform", level: "Expérience", excerpt: "Mise en service de Terraform." }],
      })],
    };
    const useCase = new ScoreMatchCandidatesUseCase(provider, embeddingProvider, new FakeLogger(), SINGLE_BATCH_OPTIONS);
    const result = await useCase.execute({ cvContext: buildCvContext(), cvMarkdown, jobs: [job], now });
    expect(result.report).toEqual({ eligible: 1, sent: 1, evaluated: 1 });
    expect(result.results[0]).toMatchObject({
      job: { id: job.id },
      score: 74,
      missingSkills: ["Exigence éliminatoire non confirmée : Certification C1."],
    });
    expect(result.skillEvidenceByJob?.get(job.id)?.[0]?.skill).toBe("Terraform");
    expect(JSON.stringify(result.results)).not.toContain("Mise en service de Terraform.");
  });

  it("returns only short, exact CV excerpts as evidence for skill levels", async () => {
    const job = buildJob();
    const verified = { skill: "TypeScript", level: "Confirmé", excerpt: "Maintenu trois API en TypeScript." };
    const longExcerpt = "Migration des services PostgreSQL. ".repeat(8).trimEnd();
    const alias = { skill: "PostgreSQL", level: "Confirmé", excerpt: "Migration réussie vers Postgres." };
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async () => [{
        ...buildScoreResult(job.id),
        skillEvidence: [
          verified,
          alias,
          { skill: "NestJS", level: "Confirmé", excerpt: "Aucune expérience en NestJS." },
          { skill: "NestJS", level: "Confirmé", excerpt: "expérience en NestJS" },
          { skill: "NestJS", level: "Confirmé", excerpt: verified.excerpt },
          { skill: "Type", level: "Confirmé", excerpt: verified.excerpt },
          { skill: "Docker", level: "Intermédiaire", excerpt: "Déployé avec Docker." },
          { ...verified, excerpt: verified.excerpt.toUpperCase() },
          { skill: "PostgreSQL", level: "Confirmé", excerpt: longExcerpt },
          { ...verified, excerpt: " " },
          { ...verified, level: 3 },
        ],
      }],
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider,
      embeddingProvider,
      new FakeLogger(),
      SINGLE_BATCH_OPTIONS,
    );

    const scoring = await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: `## Expérience\n${verified.excerpt}\n${longExcerpt}\n${alias.excerpt}\nAucune expérience en NestJS.`,
      jobs: [job],
      now,
    });

    expect(scoring.results).toHaveLength(1);
    expect(scoring).toMatchObject({ skillEvidenceByJob: new Map([[job.id, [verified, alias]]]) });
    expect(scoring.results[0]).not.toHaveProperty("skillEvidence");
  });

  it("keeps excerpts with invalid skill labels out of result explanations", async () => {
    const job = buildJob();
    const excerpt = "Maintenu trois API en TypeScript.";
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async () => [{
        ...buildScoreResult(job.id, {
          summary: `Expérience pertinente. « ${excerpt} »`,
          matchReasons: ["TypeScript", excerpt],
        }),
        skillEvidence: [{ skill: " ", level: "Confirmé", excerpt }],
      }],
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider, embeddingProvider, new FakeLogger(), SINGLE_BATCH_OPTIONS,
    );

    const scoring = await useCase.execute({ cvContext: buildCvContext(), cvMarkdown: excerpt, jobs: [job], now });

    expect(scoring.results).toMatchObject([{
      score: 80,
      summary: "Expérience pertinente. « … »",
      matchReasons: ["TypeScript"],
    }]);
    expect(scoring.skillEvidenceByJob).toBeUndefined();
  });

  it("keeps undeclared CV passages out of result explanations", async () => {
    const job = buildJob();
    const excerpt = "trois API internes migrées chez Acme";
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async () => [buildScoreResult(job.id, {
        summary: `Expérience pertinente. « ${excerpt} »`,
        matchReasons: ["TypeScript", "Machine Learning", excerpt],
        missingSkills: [`Détail : ${excerpt}`, "Docker"],
        seniorityFit: `good (${excerpt})`,
        redFlags: [excerpt],
      })],
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider, embeddingProvider, new FakeLogger(), SINGLE_BATCH_OPTIONS,
    );

    const scoring = await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: `## Expérience\nProjet : ${excerpt}.\nMachine Learning`,
      jobs: [job],
      now,
    });

    expect(scoring.results).toMatchObject([{
      score: 80,
      summary: "Expérience pertinente. « … »",
      matchReasons: ["TypeScript", "Machine Learning"],
      missingSkills: ["Détail : …", "Docker"],
      seniorityFit: "good (…)",
      redFlags: [],
    }]);
    expect(scoring.skillEvidenceByJob).toBeUndefined();
  });

  it("redacts short direct CV quotes while keeping plain skill labels", async () => {
    const job = buildJob();
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async () => [buildScoreResult(job.id, {
        summary: 'Expérience pertinente. « Projet Atlas », “Prototype interne”, ‘Service pilote’ et ‘l’atelier’. Niveau "confirmé".',
        matchReasons: ["Machine Learning"],
      })],
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider, embeddingProvider, new FakeLogger(), SINGLE_BATCH_OPTIONS,
    );

    const scoring = await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: "## Projet Atlas\nPrototype interne\nService pilote\nl’atelier\nMachine Learning",
      jobs: [job],
      now,
    });

    expect(scoring.results).toMatchObject([{
      summary: 'Expérience pertinente. « … », “…”, ‘…’ et ‘…’. Niveau "confirmé".',
      matchReasons: ["Machine Learning"],
    }]);
  });

  it("drops an over-limit evidence response while keeping a score at the limit", async () => {
    const excerpt = "Maintenu trois API en TypeScript.";
    const evidence = Array.from({ length: 33 }, () => ({
      skill: "TypeScript",
      level: "Confirmé",
      excerpt,
    }));
    const scoringProvider: ScoringProviderPort = {
      scoreBatch: async () => [
        buildScoreResult("too-many", { skillEvidence: evidence, summary: excerpt }),
        buildScoreResult("at-limit", { skillEvidence: evidence.slice(0, 32) }),
      ],
    };
    const useCase = new ScoreMatchCandidatesUseCase(
      scoringProvider, embeddingProvider, new FakeLogger(), SINGLE_BATCH_OPTIONS,
    );
    const scoring = await useCase.execute({
      cvContext: buildCvContext(),
      cvMarkdown: excerpt,
      now,
      jobs: [buildJob({ id: "too-many" }), buildJob({ id: "at-limit" })],
    });

    expect(scoring.results.map(({ job }) => job.id)).toEqual(["at-limit"]);
    expect(scoring.skillEvidenceByJob?.get("at-limit")).toHaveLength(32);
  });
});
