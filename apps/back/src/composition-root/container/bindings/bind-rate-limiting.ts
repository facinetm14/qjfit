import type { Container } from "inversify";
import type { RateLimiterPort } from "@rate-limiting/application/ports/rate-limiter.port.js";
import { scoringIpQuotaIsEnabled, type AppConfig } from "../../config.js";
import { RedisRateLimiterAdapter } from "@rate-limiting/infrastructure/adapters/output/redis-rate-limiter.adapter.js";
import { RedisCvUploadRateLimiterAdapter } from "@rate-limiting/infrastructure/adapters/output/redis-cv-upload-rate-limiter.adapter.js";
import { TYPES } from "../types.js";

export function bindRateLimiting(container: Container, config: AppConfig): void {
  if (scoringIpQuotaIsEnabled(config)) {
    container.bind(TYPES.RateLimiter).to(RedisRateLimiterAdapter).inSingletonScope();
  } else {
    container.bind<RateLimiterPort>(TYPES.RateLimiter).toConstantValue({
      reserve: async (_ip, now) => ({ allowed: true, resetAt: now, refund: async () => undefined }),
    });
  }

  // The cheap upload burst guard is independent of the daily match quota.
  container
    .bind(TYPES.CvUploadRateLimiter)
    .to(RedisCvUploadRateLimiterAdapter)
    .inSingletonScope();
}
