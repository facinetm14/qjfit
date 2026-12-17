import { OpenRouterScoringProviderAdapter } from "./openrouter-scoring-provider.adapter.js";
import type { Job } from "@jobs/domain/job.entity.js";

function job(id: string, overrides: Partial<Job> = {}): Job {
  return {
    id,
    title: `Job ${id}`,
    company: "Acme",
    location: "Paris",
    contractType: "Other",
    remotePolicy: "Unknown",
    description: "Some description.",
    url: `https://example.com/jobs/${id}`,
    source: "france-travail",
    sourceJobId: id,
    dedupKey: id,
    fetchedAt: new Date("2026-08-01T00:00:00.000Z"),
    ...overrides,
  };
}


const liveTest = process.env.QJFIT_LIVE_SCORING_TEST === "1" && process.env.OPENROUTER_API_KEY ? it : it.skip;

liveTest("scores a representative batch through the production adapter", async () => {
  const adapter = new OpenRouterScoringProviderAdapter({
    apiKey: process.env.OPENROUTER_API_KEY!,
    model: "nvidia/nemotron-3.5-super-vl:free",
    baseUrl: "https://openrouter.ai/api/v1",
    fetcher: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(105000) }),
  }, { info: jest.fn() });
  const kinds = [
    { title: "Developpeur Backend Node.js", description: "CDI. Concevoir des API REST TypeScript avec Node.js, PostgreSQL, et écrire des tests Jest." },
    { title: "Data Analyst", description: "Reporting SQL et tableaux de bord métiers. Aucune responsabilité de développement d'API." },
    { title: "Commercial assurances", description: "Prospection commerciale et vente d'assurances. Pas de programmation." },
    { title: "Recruteur IT", description: "Sourcer et recruter des développeurs TypeScript. Ce poste ne développe pas." },
  ];
  const batchSize = process.env.QJFIT_LIVE_SCORING_FULL_BATCH === "1" ? 50 : 16;
  const jobs = Array.from({length: batchSize}, (_, i) => {
    const kind = kinds[i % kinds.length]!;
    return job("fiction-" + i, {...kind, description: kind.description + " Avantages fictifs, horaires et congés. Procédure de candidature et étapes des entretiens.".repeat(24)});
  });
  const begin = Date.now();
  const raw = await adapter.scoreBatch("CV fictif : développeuse backend TypeScript, Node.js, PostgreSQL, API REST et tests Jest. Pas d’expérience vente ou recrutement.", jobs);
  const ms = Date.now() - begin;
  const rows = raw as {jobId:string;score:number;summary:string}[];
  const by = new Map(rows.map(x=>[x.jobId,x.score]));
  const primary = jobs.filter((_,i)=>i%4===0).map(j=>by.get(j.id) ?? -1);
  const secondary = jobs.filter((_,i)=>i%4===2||i%4===3).map(j=>by.get(j.id) ?? 101);
  console.log(JSON.stringify({ms,returned:rows.length,unique:by.size,primary,offTopic:secondary}));
  expect(ms).toBeLessThan(105000);
  expect(by.size).toBe(jobs.length);
  expect(rows).toHaveLength(jobs.length);
  expect(jobs.every(j=>Number.isInteger(by.get(j.id))&&(by.get(j.id)??-1)>=0&&(by.get(j.id)??101)<=100)).toBe(true);
  expect(Math.min(...primary)).toBeGreaterThanOrEqual(75);
  expect(Math.max(...secondary)).toBeLessThan(40);
}, 115000);
