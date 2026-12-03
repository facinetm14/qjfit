import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { RedisPreviewRateLimiterAdapter } from "./redis-preview-rate-limiter.adapter.js";
import {
  MAX_PREVIEW_REQUESTS_PER_MINUTE,
  PREVIEW_WINDOW_MS,
} from "@rate-limiting/domain/rate-limit-policy.js";

describe("RedisPreviewRateLimiterAdapter", () => {
  const redis = new Redis(process.env.TEST_REDIS_URL ?? "redis://localhost:6379");
  const adapter = new RedisPreviewRateLimiterAdapter(redis);
  const now = new Date("2026-07-24T10:00:00.000Z");
  const nextWindow = new Date(now.getTime() + PREVIEW_WINDOW_MS);
  let ip: string;
  let key: string;

  beforeEach(() => {
    ip = randomUUID();
    key = `preview-rate-limit:${ip}:${now.getTime()}`;
  });

  afterEach(async () => {
    await redis.del(key, `preview-rate-limit:${ip}:${nextWindow.getTime()}`);
  });

  afterAll(async () => {
    await redis.quit();
  });

  it("allows previews up to the per-minute limit and sets a window TTL once", async () => {
    const first = await adapter.consume(ip, now);
    expect(first).toEqual({
      allowed: true,
      remaining: MAX_PREVIEW_REQUESTS_PER_MINUTE - 1,
      resetAt: nextWindow,
    });
    const firstTtl = await redis.pttl(key);
    expect(firstTtl).toBeGreaterThan(0);
    expect(firstTtl).toBeLessThanOrEqual(PREVIEW_WINDOW_MS);

    await redis.pexpire(key, PREVIEW_WINDOW_MS / 2);
    const second = await adapter.consume(ip, now);
    expect(second.remaining).toBe(MAX_PREVIEW_REQUESTS_PER_MINUTE - 2);
    const secondTtl = await redis.pttl(key);
    expect(secondTtl).toBeGreaterThan(0);
    expect(secondTtl).toBeLessThanOrEqual(PREVIEW_WINDOW_MS / 2);
  });

  it("expires a counter left without a TTL by an interrupted request", async () => {
    await redis.incr(key);
    const second = await adapter.consume(ip, now);
    expect(second.remaining).toBe(MAX_PREVIEW_REQUESTS_PER_MINUTE - 2);
    expect(await redis.pttl(key)).toBeGreaterThan(0);
  });

  it("rejects previews beyond the per-minute limit with a reset time", async () => {
    for (let index = 0; index < MAX_PREVIEW_REQUESTS_PER_MINUTE; index += 1) {
      await adapter.consume(ip, now);
    }
    const rejected = await adapter.consume(ip, now);
    expect(rejected).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: nextWindow,
    });
  });

  it("uses a fresh count once the fixed window rolls over", async () => {
    await adapter.consume(ip, now);
    const next = await adapter.consume(ip, nextWindow);
    expect(next.remaining).toBe(MAX_PREVIEW_REQUESTS_PER_MINUTE - 1);
  });
});
