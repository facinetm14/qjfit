import { inject, injectable } from "inversify";
import type { Redis } from "ioredis";
import type { PreviewRateLimiterPort } from "@rate-limiting/application/ports/preview-rate-limiter.port.js";
import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";
import {
  MAX_PREVIEW_REQUESTS_PER_MINUTE,
  PREVIEW_WINDOW_MS,
} from "@rate-limiting/domain/rate-limit-policy.js";
import { TYPES } from "@composition-root/container/types.js";

function toWindowStartMs(now: Date): number {
  return Math.floor(now.getTime() / PREVIEW_WINDOW_MS) * PREVIEW_WINDOW_MS;
}

function buildKey(ip: string, now: Date): string {
  return `preview-rate-limit:${ip}:${toWindowStartMs(now)}`;
}

@injectable()
export class RedisPreviewRateLimiterAdapter implements PreviewRateLimiterPort {
  constructor(@inject(TYPES.RedisClient) private readonly redis: Redis) {}

  async consume(ip: string, now: Date): Promise<RateLimitDecision> {
    const key = buildKey(ip, now);
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.pexpire(key, PREVIEW_WINDOW_MS);
    }

    return {
      allowed: count <= MAX_PREVIEW_REQUESTS_PER_MINUTE,
      remaining: Math.max(0, MAX_PREVIEW_REQUESTS_PER_MINUTE - count),
      resetAt: new Date(toWindowStartMs(now) + PREVIEW_WINDOW_MS),
    };
  }
}
