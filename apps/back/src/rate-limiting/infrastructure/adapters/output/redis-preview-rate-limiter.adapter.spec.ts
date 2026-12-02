import type { Redis } from "ioredis";
import { RedisPreviewRateLimiterAdapter } from "./redis-preview-rate-limiter.adapter.js";
import {
  MAX_PREVIEW_REQUESTS_PER_MINUTE,
  PREVIEW_WINDOW_MS,
} from "@rate-limiting/domain/rate-limit-policy.js";

class FakeRedis {
  private readonly counts = new Map<string, number>();
  readonly keysSeen: string[] = [];
  readonly expiries: Array<{ key: string; ms: number }> = [];

  async incr(key: string): Promise<number> {
    this.keysSeen.push(key);
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return count;
  }

  async pexpire(key: string, ms: number): Promise<number> {
    this.expiries.push({ key, ms });
    return 1;
  }
}

function buildAdapter() {
  const redis = new FakeRedis();
  return {
    redis,
    adapter: new RedisPreviewRateLimiterAdapter(redis as unknown as Redis),
  };
}

describe("RedisPreviewRateLimiterAdapter", () => {
  it("allows previews up to the per-minute limit and sets a window TTL once", async () => {
    const { redis, adapter } = buildAdapter();
    const now = new Date("2026-07-24T10:00:00.000Z");

    const first = await adapter.consume("203.0.113.7", now);
    const second = await adapter.consume("203.0.113.7", now);

    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(MAX_PREVIEW_REQUESTS_PER_MINUTE - 1);
    expect(first.resetAt).toEqual(new Date("2026-07-24T10:01:00.000Z"));
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(MAX_PREVIEW_REQUESTS_PER_MINUTE - 2);
    expect(redis.expiries).toEqual([
      { key: redis.keysSeen[0], ms: PREVIEW_WINDOW_MS },
    ]);
  });

  it("rejects previews beyond the per-minute limit with a reset time", async () => {
    const { adapter } = buildAdapter();
    const now = new Date("2026-07-24T10:00:00.000Z");

    for (let index = 0; index < MAX_PREVIEW_REQUESTS_PER_MINUTE; index += 1) {
      await adapter.consume("203.0.113.7", now);
    }
    const rejected = await adapter.consume("203.0.113.7", now);

    expect(rejected.allowed).toBe(false);
    expect(rejected.remaining).toBe(0);
    expect(rejected.resetAt).toEqual(new Date("2026-07-24T10:01:00.000Z"));
  });

  it("uses a fresh count and key once the fixed window rolls over", async () => {
    const { redis, adapter } = buildAdapter();
    const firstWindow = new Date("2026-07-24T10:00:00.000Z");
    const nextWindow = new Date("2026-07-24T10:01:00.000Z");

    const first = await adapter.consume("203.0.113.7", firstWindow);
    const next = await adapter.consume("203.0.113.7", nextWindow);

    expect(first.remaining).toBe(MAX_PREVIEW_REQUESTS_PER_MINUTE - 1);
    expect(next.remaining).toBe(MAX_PREVIEW_REQUESTS_PER_MINUTE - 1);
    expect(redis.keysSeen[0]).not.toBe(redis.keysSeen[1]);
  });
});
