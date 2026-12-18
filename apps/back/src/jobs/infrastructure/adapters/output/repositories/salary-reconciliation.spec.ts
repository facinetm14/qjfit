import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { NormalizeAndPersistJobsUseCase } from "@jobs/application/usecases/normalize-and-persist-jobs.usecase.js";
import { matchesSearchCriteria } from "@match/domain/match-criteria.js";
import { OpenRouterScoringProviderAdapter } from "@scoring/infrastructure/adapters/output/openrouter-scoring-provider.adapter.js";
import type { RawJob } from "@shared/domain/raw-job.entity.js";
import { PrismaJobsRepository } from "./prisma-jobs.repository.js";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ??
  "postgresql://QJFit:password@localhost:5432/QJFit";

describe("salary selection on a deduplicated job", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
  const repository = new PrismaJobsRepository(prisma);
  const normalize = new NormalizeAndPersistJobsUseCase(repository);
  const testSources: string[] = [];

  afterEach(async () => {
    await prisma.job.deleteMany({ where: { source: { in: testSources } } });
    testSources.length = 0;
  });
  afterAll(() => prisma.$disconnect());

  it.each(["employer first", "platform first"])("uses the same fixed range for display, filter and scoring (%s)", async (order) => {
    const id = randomUUID();
    const common = {
      title: "Développeuse backend",
      company: "Employeur fictif " + id,
      location: "Paris",
      contractType: "CDI" as const,
      url: "https://employer.example/jobs/" + id,
      publishedAt: new Date("2026-12-17T10:00:00Z"),
      description: "Développer une API PostgreSQL ; indication contradictoire du texte libre : 61 000 euros.",
      raw: null,
    };
    const employer: RawJob = {
      ...common,
      source: "fixture-employer-" + id,
      sourceJobId: id,
      salaryOrigin: "employer",
      salaryLabel: "42 000–49 000 € fixes par an",
    };
    const platform: RawJob = {
      ...common,
      source: "fixture-platform-" + id,
      sourceJobId: id,
      salaryOrigin: "platform",
      salaryLabel: "48 000–61 000 € fixes par an",
    };
    testSources.push(employer.source, platform.source);
    const observations = order === "employer first" ? [employer, platform] : [platform, employer];
    expect(await normalize.execute(observations)).toEqual({ created: 1, skipped: 1 });
    const read = async () => (await repository.findMany()).filter((job) => job.company === common.company);
    const rows = await read();
    expect(rows).toHaveLength(1);
    const [offer] = rows;
    expect(offer).toMatchObject({
      salaryLabel: employer.salaryLabel,
      salaryMin: 42000,
      salaryMax: 49000,
      conditionsVersion: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    const now = new Date();
    expect(matchesSearchCriteria(offer!, { minimumSalary: 49000 }, now)).toBe(true);
    expect(matchesSearchCriteria(offer!, { minimumSalary: 49001 }, now)).toBe(false);

    let prompt = "";
    let policy = "";
    const fetcher: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { messages: readonly { content: string; role: string }[] };
      policy = body.messages.find((message) => message.role === "system")?.content ?? "";
      prompt = body.messages.filter((message) => message.role === "user").map((message) => message.content).join("\n");
      return Response.json({ choices: [{ message: { content: "[]" } }] });
    };
    const scorer = new OpenRouterScoringProviderAdapter({
      apiKey: "fixture-not-a-credential", model: "fixture", baseUrl: "https://provider.example", fetcher,
    }, { info: jest.fn() });
    await scorer.scoreBatch("Profil fictif : Backend Developer PostgreSQL.", [offer!], { minimumSalary: 45000 });
    expect(prompt).toContain("fixed annual salary (EUR): 42000 to 49000");
    expect(prompt).not.toContain("fixed annual salary (EUR): 48000 to 61000");
    expect(policy).toContain("never infer or override them from the offer description");

    expect(await normalize.execute(observations)).toEqual({ created: 0, skipped: 2 });
    expect((await read())[0]!.conditionsVersion).toEqual(offer!.conditionsVersion);
    await normalize.execute([{ ...employer, salaryLabel: "Annuel de 42000 Euros à 49000 Euros" }]);
    expect((await read())[0]!.conditionsVersion).toEqual(offer!.conditionsVersion);
    await normalize.execute([{ ...employer, salaryLabel: "42 000–55 000 € fixes par an" }]);
    expect((await read())[0]).toMatchObject({ salaryMin: 42000, salaryMax: 55000 });
    expect((await read())[0]!.conditionsVersion).not.toEqual(offer!.conditionsVersion);
  });
});
