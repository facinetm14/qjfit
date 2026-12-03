import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { RedisCvUploadRateLimiterAdapter } from "./redis-cv-upload-rate-limiter.adapter.js";
import {
  MAX_CV_UPLOADS_PER_MINUTE,
  CV_UPLOAD_WINDOW_MS,
} from "@rate-limiting/domain/rate-limit-policy.js";

describe("RedisCvUploadRateLimiterAdapter", () => {
  const redis = new Redis(process.env.TEST_REDIS_URL ?? "redis://localhost:6379");
  const adapter = new RedisCvUploadRateLimiterAdapter(redis);
  const now = new Date("2026-07-24T10:00:00.000Z");
  const nextWindow = new Date(now.getTime() + CV_UPLOAD_WINDOW_MS);
  let ip: string;
  let key: string;

  beforeEach(() => {
    ip = randomUUID();
    key = `preview-rate-limit:${ip}:${now.getTime()}`;
  });

  afterEach(async () => {
    await redis.del(
      key,
      `preview-rate-limit:${ip}:${nextWindow.getTime()}`,
      `match-upload-rate-limit:${ip}:${now.getTime()}`,
    );
  });

  afterAll(async () => {
    await redis.quit();
  });

  it("allows previews up to the per-minute limit and sets a window TTL once", async () => {
    const first = await adapter.consume("preview", ip, now);
    expect(first).toEqual({
      allowed: true,
      remaining: MAX_CV_UPLOADS_PER_MINUTE - 1,
      resetAt: nextWindow,
    });
    const firstTtl = await redis.pttl(key);
    expect(firstTtl).toBeGreaterThan(0);
    expect(firstTtl).toBeLessThanOrEqual(CV_UPLOAD_WINDOW_MS);

    await redis.pexpire(key, CV_UPLOAD_WINDOW_MS / 2);
    const second = await adapter.consume("preview", ip, now);
    expect(second.remaining).toBe(MAX_CV_UPLOADS_PER_MINUTE - 2);
    const secondTtl = await redis.pttl(key);
    expect(secondTtl).toBeGreaterThan(0);
    expect(secondTtl).toBeLessThanOrEqual(CV_UPLOAD_WINDOW_MS / 2);
  });

  it("expires a counter left without a TTL by an interrupted request", async () => {
    await redis.incr(key);
    const second = await adapter.consume("preview", ip, now);
    expect(second.remaining).toBe(MAX_CV_UPLOADS_PER_MINUTE - 2);
    expect(await redis.pttl(key)).toBeGreaterThan(0);
  });

  it("rejects previews beyond the per-minute limit with a reset time", async () => {
    for (let index = 0; index < MAX_CV_UPLOADS_PER_MINUTE; index += 1) {
      await adapter.consume("preview", ip, now);
    }
    const rejected = await adapter.consume("preview", ip, now);
    expect(rejected).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: nextWindow,
    });
  });

  it("counts match uploads independently of previews for the same IP", async () => {
    await adapter.consume("preview", ip, now);
    for (let index = 0; index < MAX_CV_UPLOADS_PER_MINUTE; index += 1) {
      expect((await adapter.consume("match", ip, now)).allowed).toBe(true);
    }

    expect((await adapter.consume("match", ip, now)).allowed).toBe(false);
    expect((await adapter.consume("preview", ip, now)).remaining).toBe(MAX_CV_UPLOADS_PER_MINUTE - 2);
  });

  it("uses a fresh count once the fixed window rolls over", async () => {
    await adapter.consume("preview", ip, now);
    const next = await adapter.consume("preview", ip, nextWindow);
    expect(next.remaining).toBe(MAX_CV_UPLOADS_PER_MINUTE - 1);
  });
});
