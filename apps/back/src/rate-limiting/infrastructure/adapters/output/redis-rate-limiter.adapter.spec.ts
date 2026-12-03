// Integration tests against a real Redis instance (see docker-compose.yml's
// `redis` service, or CI's Redis service container) — a mocked ioredis client
// checks reservations, expirations and refunds directly in Redis.
import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import { RedisRateLimiterAdapter } from "./redis-rate-limiter.adapter.js";
import { MAX_MATCH_REQUESTS_PER_DAY } from "@rate-limiting/domain/rate-limit-policy.js";
import { toCalendarDateKey } from "@rate-limiting/domain/rate-limit-window.js";

const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379";

function buildKey(ip: string, now: Date): string {
  return `match-rate-limit:${ip}:${toCalendarDateKey(now)}`;
}

describe("RedisRateLimiterAdapter (integration)", () => {
  const redis = new Redis(TEST_REDIS_URL);
  const adapter = new RedisRateLimiterAdapter(redis);
  const keysToClean: string[] = [];

  afterEach(async () => {
    if (keysToClean.length > 0) {
      for (const key of keysToClean) {
        const receipts = await redis.keys(`${key}:reservation:*`);
        await redis.del(key, ...receipts);
      }
      keysToClean.length = 0;
    }
  });

  afterAll(async () => {
    await redis.quit();
  });

  it("allows the first request of the day and sets a real TTL until midnight", async () => {
    const ip = randomUUID();
    const now = new Date("2026-07-24T10:00:00.000Z");
    keysToClean.push(buildKey(ip, now));

    const decision = await adapter.reserve(ip, now);

    expect(decision.allowed).toBe(true);
    expect(decision.remaining).toBe(MAX_MATCH_REQUESTS_PER_DAY - 1);
    expect(decision.resetAt).toEqual(new Date("2026-07-25T00:00:00.000Z"));

    const ttl = await redis.pttl(buildKey(ip, now));
    const fourteenHoursMs = 14 * 60 * 60 * 1000;
    expect(ttl).toBeGreaterThan(fourteenHoursMs - 5000);
    expect(ttl).toBeLessThanOrEqual(fourteenHoursMs);
  });

  it("allows requests up to the daily limit without resetting the TTL on repeat requests", async () => {
    const ip = randomUUID();
    const now = new Date("2026-07-24T10:00:00.000Z");
    keysToClean.push(buildKey(ip, now));
    await adapter.reserve(ip, now);
    await redis.pexpire(buildKey(ip, now), 60_000);
    const secondDecision = await adapter.reserve(ip, now);

    expect(secondDecision.allowed).toBe(true);
    expect(secondDecision.remaining).toBe(0);
    expect(await redis.pttl(buildKey(ip, now))).toBeLessThanOrEqual(60_000);
  });

  it("rejects a 3rd request from the same IP on the same calendar day", async () => {
    const ip = randomUUID();
    const now = new Date("2026-07-24T10:00:00.000Z");
    keysToClean.push(buildKey(ip, now));

    const decisions = await Promise.all([
      adapter.reserve(ip, now),
      adapter.reserve(ip, now),
      adapter.reserve(ip, now),
    ]);
    const allowed = decisions.filter((decision) => decision.allowed);

    expect(allowed).toHaveLength(MAX_MATCH_REQUESTS_PER_DAY);
    expect(decisions.find((decision) => !decision.allowed)?.remaining).toBe(0);
    expect(await redis.get(buildKey(ip, now))).toBe(String(MAX_MATCH_REQUESTS_PER_DAY));

    const reservation = allowed[0];
    if (!reservation?.allowed) throw new Error("Expected an allowed reservation");
    expect(await reservation.refund(now)).toBe(1);
    expect((await adapter.reserve(ip, now)).remaining).toBe(0);
    expect(await reservation.refund(now)).toBe(0);
    expect(await redis.get(buildKey(ip, now))).toBe(String(MAX_MATCH_REQUESTS_PER_DAY));
  });

  it("uses a fresh key (and thus a fresh count) once the calendar day rolls over", async () => {
    const ip = randomUUID();
    const day1 = new Date("2026-07-24T23:59:59.000Z");
    const day2 = new Date("2026-07-25T00:00:00.000Z");
    keysToClean.push(buildKey(ip, day1), buildKey(ip, day2));

    const day1Decision = await adapter.reserve(ip, day1);
    const day2Decision = await adapter.reserve(ip, day2);

    expect(day1Decision.remaining).toBe(MAX_MATCH_REQUESTS_PER_DAY - 1);
    expect(day2Decision.remaining).toBe(MAX_MATCH_REQUESTS_PER_DAY - 1);
    if (!day1Decision.allowed) throw new Error("Expected an allowed reservation");
    await day1Decision.refund(day2);
    expect(await redis.get(buildKey(ip, day2))).toBe("1");
  });

  it("reports the new day's balance after refunding a prior-day reservation", async () => {
    const ip = randomUUID();
    const beforeMidnight = new Date("2026-07-24T23:59:55.000Z");
    const afterMidnight = new Date("2026-07-25T00:00:00.000Z");
    keysToClean.push(buildKey(ip, beforeMidnight), buildKey(ip, afterMidnight));
    const priorAttempt = await adapter.reserve(ip, beforeMidnight);
    if (!priorAttempt.allowed) throw new Error("Expected an allowed reservation");
    await adapter.reserve(ip, afterMidnight);
    await adapter.reserve(ip, afterMidnight);

    expect(await priorAttempt.refund(afterMidnight)).toBe(0);
    expect(await priorAttempt.refund(afterMidnight)).toBe(0);
    expect((await adapter.reserve(ip, afterMidnight)).allowed).toBe(false);
  });
});
