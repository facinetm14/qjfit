import { randomUUID } from "node:crypto";
import { inject, injectable } from "inversify";
import type { Redis } from "ioredis";
import type {
  MatchAttemptDecision,
  RateLimiterPort,
} from "@rate-limiting/application/ports/rate-limiter.port.js";
import { MAX_MATCH_REQUESTS_PER_DAY } from "@rate-limiting/domain/rate-limit-policy.js";
import {
  msUntilNextMidnightUtc,
  toCalendarDateKey,
} from "@rate-limiting/domain/rate-limit-window.js";
import { TYPES } from "@composition-root/container/types.js";

// A receipt lets a Redis retry identify the same reservation. Both keys
// expire with the original daily window.
const reserveAttempt = `
  local count = tonumber(redis.call('GET', KEYS[1]) or '0')
  if redis.call('EXISTS', KEYS[2]) == 1 then return count end
  if count >= tonumber(ARGV[1]) then return -1 end
  count = redis.call('INCR', KEYS[1])
  redis.call('PEXPIRE', KEYS[1], ARGV[2], 'NX')
  redis.call('SET', KEYS[2], '1', 'PX', math.max(1, redis.call('PTTL', KEYS[1])))
  return count
`;

// The reservation and current balance can belong to different UTC days.
const refundAttempt = `
  local count = tonumber(redis.call('GET', KEYS[1]) or '0')
  if redis.call('DEL', KEYS[2]) == 1 and count > 0 then
    redis.call('DECR', KEYS[1])
  end
  return tonumber(redis.call('GET', KEYS[3]) or '0')
`;

function readCount(value: unknown): number {
  if (typeof value !== "number") {
    throw new Error("Redis returned an invalid match quota counter");
  }
  return value;
}

@injectable()
export class RedisRateLimiterAdapter implements RateLimiterPort {
  constructor(@inject(TYPES.RedisClient) private readonly redis: Redis) {}

  async reserve(ip: string, now: Date): Promise<MatchAttemptDecision> {
    const prefix = `match-rate-limit:${ip}:`;
    const key = prefix + toCalendarDateKey(now);
    const receipt = `${key}:reservation:${randomUUID()}`;
    const ttl = msUntilNextMidnightUtc(now);
    const resetAt = new Date(now.getTime() + ttl);
    const count = readCount(
      await this.redis.eval(reserveAttempt, 2, key, receipt, MAX_MATCH_REQUESTS_PER_DAY, ttl),
    );
    if (count === -1) return { allowed: false, remaining: 0, resetAt };

    return {
      allowed: true,
      remaining: Math.max(0, MAX_MATCH_REQUESTS_PER_DAY - count),
      resetAt,
      refund: async (settledAt) => {
        const currentKey = prefix + toCalendarDateKey(settledAt);
        const updated = readCount(
          await this.redis.eval(refundAttempt, 3, key, receipt, currentKey),
        );
        return Math.max(0, MAX_MATCH_REQUESTS_PER_DAY - updated);
      },
    };
  }
}
