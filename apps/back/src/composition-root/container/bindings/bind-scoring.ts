import type { Container } from "inversify";
import { scoringCapacityIsEnforced, type AppConfig } from "../../config.js";
import {
  OpenRouterScoringProviderAdapter,
  type OpenRouterScoringProviderAdapterOptions,
} from "@scoring/infrastructure/adapters/output/openrouter-scoring-provider.adapter.js";
import { StubEmbeddingProviderAdapter } from "@scoring/infrastructure/adapters/output/embedding/stub-embedding-provider.adapter.js";
import type { ScoreMatchCandidatesOptions } from "@scoring/application/usecases/score-match-candidates.usecase.js";
import { TYPES } from "../types.js";

export function bindScoring(container: Container, config: AppConfig): void {
  container
    .bind<ScoreMatchCandidatesOptions>(TYPES.ScoreMatchCandidatesOptions)
    .toConstantValue({
      candidateLimit: config.SCORING_SINGLE_BATCH
        ? Math.min(config.SCORING_CANDIDATE_LIMIT, config.SCORING_BATCH_SIZE)
        : config.SCORING_CANDIDATE_LIMIT,
      decayDays: config.SCORING_DECAY_DAYS,
      roleSimilarityThreshold: config.ROLE_SIMILARITY_THRESHOLD,
      batchSize: config.SCORING_BATCH_SIZE,
      enforceCapacity: scoringCapacityIsEnforced(config),
    });

  container
    .bind<OpenRouterScoringProviderAdapterOptions>(
      TYPES.OpenRouterScoringProviderAdapterOptions,
    )
    .toConstantValue({
      apiKey: config.OPENROUTER_API_KEY,
      model: config.OPENROUTER_MODEL,
      baseUrl: config.OPENROUTER_BASE_URL.replace(/\/+$/, ""),
    });

  container
    .bind(TYPES.ScoringProvider)
    .to(OpenRouterScoringProviderAdapter)
    .inSingletonScope();

  container
    .bind(TYPES.EmbeddingProvider)
    .to(StubEmbeddingProviderAdapter)
    .inSingletonScope();
}
