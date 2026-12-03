import { inject, injectable } from "inversify";
import type { Redis } from "ioredis";
import type { CvUploadRateLimiterPort } from "@rate-limiting/application/ports/cv-upload-rate-limiter.port.js";
import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";
import {
  MAX_CV_UPLOADS_PER_MINUTE,
  CV_UPLOAD_WINDOW_MS,
  type CvUploadPurpose,
} from "@rate-limiting/domain/rate-limit-policy.js";
import { TYPES } from "@composition-root/container/types.js";

// The counter and its expiry must survive client disconnects together.
const consumeUpload = `
  local count = redis.call('INCR', KEYS[1])
  redis.call('PEXPIRE', KEYS[1], ARGV[1], 'NX')
  return count
`;

function toWindowStartMs(now: Date): number {
  return Math.floor(now.getTime() / CV_UPLOAD_WINDOW_MS) * CV_UPLOAD_WINDOW_MS;
}

function buildKey(purpose: CvUploadPurpose, ip: string, now: Date): string {
  const prefix = purpose === "preview" ? "preview-rate-limit" : "match-upload-rate-limit";
  return `${prefix}:${ip}:${toWindowStartMs(now)}`;
}

@injectable()
export class RedisCvUploadRateLimiterAdapter implements CvUploadRateLimiterPort {
  constructor(@inject(TYPES.RedisClient) private readonly redis: Redis) {}

  async consume(purpose: CvUploadPurpose, ip: string, now: Date): Promise<RateLimitDecision> {
    const key = buildKey(purpose, ip, now);
    const count = await this.redis.eval(consumeUpload, 1, key, CV_UPLOAD_WINDOW_MS);
    if (typeof count !== "number") {
      throw new Error("Redis returned an invalid CV upload counter");
    }

    return {
      allowed: count <= MAX_CV_UPLOADS_PER_MINUTE,
      remaining: Math.max(0, MAX_CV_UPLOADS_PER_MINUTE - count),
      resetAt: new Date(toWindowStartMs(now) + CV_UPLOAD_WINDOW_MS),
    };
  }
}
