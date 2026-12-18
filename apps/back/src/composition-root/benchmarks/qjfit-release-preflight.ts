import type { Job } from "@jobs/domain/job.entity.js";
import { extractCvContext } from "@cv/domain/extract-cv-context.js";
import { stripCvContactDetails } from "@cv/domain/convert-cv-to-markdown.js";
import { ScoreMatchCandidatesUseCase } from "@scoring/application/usecases/score-match-candidates.usecase.js";
import { StubScoringProviderAdapter } from "@scoring/infrastructure/adapters/output/stub-scoring-provider.adapter.js";
import { StubEmbeddingProviderAdapter } from "@scoring/infrastructure/adapters/output/embedding/stub-embedding-provider.adapter.js";
import { createHash } from "node:crypto";

type Cv = { readonly id: string; readonly family: string; readonly markdown: string; readonly expectedTopFive: string };
type FixtureOffer = {
  readonly id: string;
  readonly title: string;
  readonly family: string | null;
  readonly description: string;
  readonly location: string;
  readonly workMode: "hybrid" | "onSite" | "remote";
  readonly contract: "CDI";
  readonly publishedAt: string;
};
type FrozenCorpus = {
  readonly version: string;
  readonly referenceTime: string;
  readonly cvs: readonly Cv[];
  readonly offers: readonly FixtureOffer[];
  readonly runSettings: { readonly candidateLimit: number };
};

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function syntheticJobs(offers: readonly FixtureOffer[], now: Date): readonly Job[] {
  return offers.map(offer => ({
    id: offer.id,
    title: offer.title,
    description: offer.description,
    location: offer.location,
    remotePolicy: offer.workMode === "hybrid" ? "Hybrid" : offer.workMode === "remote" ? "Full" : "OnSite",
    contractType: offer.contract,
    company: "Employeur fictif",
    url: "https://example.invalid/fixture/" + offer.id,
    source: "qjfit-release-fictional",
    sourceJobId: offer.id,
    dedupKey: offer.id,
    fetchedAt: now,
    publishedAt: new Date(offer.publishedAt),
  }));
}

function explicitFixtureTarget(markdown: string): string {
  const match = /^## Poste recherché\s*\n([^\n]+)$/mu.exec(markdown);
  if (!match?.[1]?.trim()) throw new Error("A fixture CV lacks its explicit target role");
  return match[1].trim();
}

/**
 * A transport-free preflight of the real scorer use case. Do not initialize
 * the app container, load env files, read credentials or call real providers.
 * The mock ranking intentionally cannot release the product.
 */
export async function buildOfflinePreflight(rawCorpus: string) {
  const fixture = JSON.parse(rawCorpus) as FrozenCorpus;
  if (fixture.version !== "1.0.0" || fixture.offers.length !== 45 || fixture.cvs.length !== 4) {
    throw new Error("Expected the frozen fictional release corpus v1");
  }
  const now = new Date(fixture.referenceTime);
  const jobs = syntheticJobs(fixture.offers, now);
  const familiesById = new Map(fixture.offers.map(offer => [offer.id, offer.family]));
  const rows = [];
  for (const cv of fixture.cvs) {
    const finalCv = stripCvContactDetails(cv.markdown);
    if (finalCv !== cv.markdown) throw new Error("Fixture preview altered; verify the frozen corpus before running");
    const logger = { error: () => { throw new Error("Unexpected malformed result in offline scorer"); } };
    const scorer = new ScoreMatchCandidatesUseCase(
      new StubScoringProviderAdapter(), new StubEmbeddingProviderAdapter(), logger,
      { candidateLimit: fixture.runSettings.candidateLimit, decayDays: 14, roleSimilarityThreshold: 0.25, batchSize: 50 },
    );
    const context = { ...extractCvContext(finalCv), targetRole: explicitFixtureTarget(finalCv) };
    const outcome = await scorer.execute({ cvContext: context, cvMarkdown: finalCv, jobs, now });
    rows.push({
      cvId: cv.id,
      finalCvSha256: sha256(finalCv),
      collected: jobs.length,
      report: outcome.report,
      matchingFamilyReached: outcome.results.filter(result => familiesById.get(result.job.id) === cv.family).length,
      proposedAnchorReached: outcome.results.some(result => result.job.id === cv.expectedTopFive),
      ranking: outcome.results.map(result => ({
        offerId: result.job.id,
        score: result.score,
        skillEvidence: outcome.skillEvidenceByJob?.get(result.job.id) ?? [],
      })),
    });
  }
  return {
    mode: "dry-run" as const,
    releaseEvidence: false,
    corpusSha256: sha256(rawCorpus),
    provider: "offline-stub",
    referenceTime: fixture.referenceTime,
    warning: "Scores are hashes of fixture IDs, not quality evidence. Never release based on this preflight.",
    cases: rows,
  };
}
