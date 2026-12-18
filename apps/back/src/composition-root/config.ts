import { z } from "zod";
import { scoringCapacitySettings } from "@scoring/domain/scoring-capacity.js";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive(),
  CORS_ORIGIN: z.string().url(),
  FRANCE_TRAVAIL_BASE_URL: z
    .string()
    .default("https://api.francetravail.io/partenaire/offresdemploi/v2"),
  FRANCE_TRAVAIL_AUTH_URL: z
    .string()
    .default(
      "https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=/partenaire",
    ),
  FRANCE_TRAVAIL_SCOPE: z
    .string()
    .default("api_offresdemploiv2 o2dsoffre"),
  FRANCE_TRAVAIL_CLIENT_ID: z.string().default(""),
  FRANCE_TRAVAIL_CLIENT_SECRET: z.string().default(""),
  // Requested `range` window size per page of /offres/search, clamped to the
  // API's documented max span of 150 — see FranceTravailConnector's
  // MAX_PAGE_SPAN doc comment. The connector paginates through successive
  // windows of this size until the source is exhausted.
  FRANCE_TRAVAIL_PAGE_SIZE: z.coerce.number().int().min(1).max(150).default(150),
  WTTJ_RSS_FEED_URL: z.string().default(""),
  // PRD §3.4: recency tiebreak takes the top N most-recent relevance-filtered
  // jobs as LLM-scoring candidates.
  SCORING_CANDIDATE_LIMIT: z.coerce.number().int().min(1).default(50),
  // PRD §3.4 final ranking: ranking_score = score * exp(-days_since_posted / decay_days).
  SCORING_DECAY_DAYS: z.coerce.number().int().min(1).default(14),
  // Role gate (issue #14): minimum cosine similarity between the CV's stated
  // target role and a job's title for the job to clear the family-match
  // tier. See StubEmbeddingProviderAdapter's doc comment for how the stub
  // vector space behaves; 0.25 cleanly separates related titles
  // (>= 0.4 in that space) from unrelated ones (<= 0.16).
  ROLE_SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.25),
  // Batched scoring (issue #16): how many candidate jobs share a single
  // scoring call's CV payload, instead of one call per job. Defaults to 50
  // (the full SCORING_CANDIDATE_LIMIT) so a match request costs a single
  // OpenRouter free-tier request instead of up to 5 — see ADR 0020.
  SCORING_BATCH_SIZE: z.coerce.number().int().min(1).default(50),
  SCORING_SINGLE_BATCH: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  // No implicit switch to public or personal scoring on an existing VPS.
  SCORING_CAPACITY_MODE: z.enum(["legacy", "public", "self-hosted"]).default("legacy"),
  SCORING_CAPACITY_DAILY_CALLS: z.preprocess(
    (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
    z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  ),
  SCORING_CAPACITY_AFTERNOON_RESERVE: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  SCORING_CAPACITY_IP_QUOTA: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  // Real ScoringProviderPort adapter (issue #21, ADR 0020) — interim free
  // provider via OpenRouter, ahead of a later paid Claude-backed adapter.
  // No fallback provider, so this is hard-required at boot like the other
  // scoring options above.
  OPENROUTER_API_KEY: z.string().min(1),
  OPENROUTER_MODEL: z.string().default("nvidia/nemotron-3.5-super-vl:free"),
  OPENROUTER_BASE_URL: z.string().default("https://openrouter.ai/api/v1"),
});

export type AppConfig = Readonly<z.infer<typeof envSchema>>;

export function scoringCapacityIsEnforced(config: AppConfig): boolean {
  return config.SCORING_CAPACITY_MODE !== "legacy" ||
    config.SCORING_CAPACITY_DAILY_CALLS !== undefined || config.SCORING_CAPACITY_AFTERNOON_RESERVE ||
    config.SCORING_CAPACITY_IP_QUOTA;
}

export function scoringIpQuotaIsEnabled(config: AppConfig): boolean {
  return !scoringCapacityIsEnforced(config) || resolveScoringCapacitySettings(config).ipQuotaEnabled;
}

export function resolveScoringCapacitySettings(config: AppConfig) {
  const mode = config.SCORING_CAPACITY_MODE === "public" ? "public" : "self-hosted";
  if (mode === "public" && config.OPENROUTER_BASE_URL.replace(/\/+$/, "") !== "https://openrouter.ai/api/v1") {
    throw new Error("Invalid environment configuration: OPENROUTER_BASE_URL requires official HTTPS OpenRouter in public mode");
  }
  try {
    return scoringCapacitySettings({
      mode,
      model: config.OPENROUTER_MODEL,
      dailyCalls: config.SCORING_CAPACITY_DAILY_CALLS ?? null,
      reserveUntilAfternoon: config.SCORING_CAPACITY_AFTERNOON_RESERVE,
      ipQuotaEnabled: config.SCORING_CAPACITY_IP_QUOTA,
    });
  } catch {
    // Only configuration names are reported; supplied values are never logged.
    throw new Error("Invalid environment configuration: OPENROUTER_MODEL or SCORING_CAPACITY_DAILY_CALLS");
  }
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const missingVars = parsed.error.issues.map((issue) =>
      issue.path.join("."),
    );
    throw new Error(
      `Invalid environment configuration: ${missingVars.join(", ")}`,
    );
  }

  resolveScoringCapacitySettings(parsed.data);
  return parsed.data;
}
