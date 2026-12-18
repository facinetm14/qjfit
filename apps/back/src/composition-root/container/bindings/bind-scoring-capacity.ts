import type { Container } from "inversify";
import type { Redis } from "ioredis";
import { RedisScoringCapacityAdapter } from "@scoring/infrastructure/adapters/output/redis-scoring-capacity.adapter.js";
import { resolveScoringCapacitySettings, type AppConfig } from "../../config.js";
import { TYPES } from "../types.js";

export function bindScoringCapacity(container: Container, config: AppConfig): void {
  const settings = resolveScoringCapacitySettings(config);
  container.bind<RedisScoringCapacityAdapter>(TYPES.ScoringCapacity)
    .toDynamicValue((context) => new RedisScoringCapacityAdapter(context.get<Redis>(TYPES.RedisClient), settings))
    .inSingletonScope();
}
