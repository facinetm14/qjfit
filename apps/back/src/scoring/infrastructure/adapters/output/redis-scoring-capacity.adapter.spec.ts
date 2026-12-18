import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { scoringCapacitySettings } from "../../../domain/scoring-capacity.js";
import { RedisScoringCapacityAdapter } from "./redis-scoring-capacity.adapter.js";

const start = Date.parse("2026-12-18T14:00:00Z");
const publicMode = scoringCapacitySettings({ mode: "public", model: "owner/model:free", dailyCalls: 7 });
const personal = scoringCapacitySettings({ mode: "self-hosted", model: "owner/model" });
const redisUrl = process.env.TEST_REDIS_URL ?? "redis://localhost:6379";

describe("shared scoring capacity Redis adapter", () => {
  it("counts concurrent admissions exactly against a shared limit across connections", async () => {
    const key = `test:scoring-capacity:${randomUUID()}`;
    const clients = [new Redis(redisUrl), new Redis(redisUrl)];
    try {
      const adapters = clients.map((redis) => new RedisScoringCapacityAdapter(redis, publicMode, key, () => start));
      const decisions = await Promise.all(Array.from({ length: 20 }, (_, i) =>
        adapters[i % 2]!.acquire({ requestId: String(i), hasOffers: true }),
      ));
      expect(decisions.filter(({ allowed }) => allowed)).toHaveLength(7);
      expect(await adapters[1]!.inspect()).toEqual({
        status: "daily-limit", retryAt: Date.parse("2026-12-18T23:00:00Z"),
      });
    } finally {
      await clients[0]!.del(key);
      await Promise.all(clients.map((client) => client.quit()));
    }
  });

  it("admits a single recovery probe across connections without charging empty submissions", async () => {
    const key = `test:scoring-capacity:${randomUUID()}`;
    const clients = [new Redis(redisUrl), new Redis(redisUrl)];
    let now = start;
    try {
      const one = new RedisScoringCapacityAdapter(clients[0]!, publicMode, key, () => now);
      const two = new RedisScoringCapacityAdapter(clients[1]!, publicMode, key, () => now);
      expect(await one.overload(null)).toBe(true);
      expect(await two.inspect()).toEqual({ status: "suspended", retryAt: start + 60_000 });
      now += 60_000;
      expect((await two.acquire({ requestId: "empty", hasOffers: false })).allowed).toBe(false);
      const attempts = await Promise.all([
        one.acquire({ requestId: "one", hasOffers: true }),
        two.acquire({ requestId: "two", hasOffers: true }),
      ]);
      const admitted = attempts.filter((d) => d.allowed);
      expect(admitted).toHaveLength(1);
      expect(await two.finishProbe("empty", 1)).toBe(false);
      expect(await two.finishProbe(admitted[0]!.probeId!, 1)).toBe(true);
      expect(await one.inspect()).toEqual({ status: "available" });
      const stored = JSON.parse((await clients[0]!.get(key))!);
      expect(stored.state.calls).toBe(1);
    } finally {
      await clients[0]!.del(key);
      await Promise.all(clients.map((client) => client.quit()));
    }
  });

  it("fails closed publicly, but leaves personal scoring usable on Redis failure", async () => {
    const offline = {
      get: async () => { throw new Error("offline"); },
      eval: async () => { throw new Error("unexpected write"); },
    };
    const locked = new RedisScoringCapacityAdapter(offline, publicMode, "test:public", () => start);
    const open = new RedisScoringCapacityAdapter(offline, personal, "test:personal", () => start);
    const request = { requestId: "id", hasOffers: true };
    expect(await locked.inspect()).toEqual({ status: "capacity-unavailable", retryAt: start + 60_000 });
    expect((await locked.acquire(request)).allowed).toBe(false);
    expect(await open.inspect()).toEqual({ status: "available" });
    expect(await open.acquire(request)).toEqual({ allowed: true });
    expect((await open.acquire({ ...request, hasOffers: false })).allowed).toBe(false);
  });

  it("rejects public calls rather than overwriting corrupt persisted state", async () => {
    const broken = {
      get: async () => '{"revision":1,"state":{"dayKey":"2026-12-18","calls":-1}}',
      eval: async () => { throw new Error("unexpected write"); },
    };
    const adapter = new RedisScoringCapacityAdapter(broken, publicMode, "test:broken", () => start);
    expect((await adapter.acquire({ requestId: "public", hasOffers: true })).allowed).toBe(false);
  });
});

describe("Redis preflight under a stalled connection", () => {
  it("fails closed promptly and shares its pending GET across repeated inspections", async () => {
    jest.useFakeTimers();
    try {
      let release!: (value: string | null) => void;
      const redis = {
        get: jest.fn(() => new Promise<string | null>((resolve) => { release = resolve; })),
        eval: jest.fn(async () => 1),
      };
      const settings = scoringCapacitySettings({ mode: "public", model: "test/model:free" });
      const now = Date.parse("2026-07-24T10:00:00.000Z");
      const adapter = new RedisScoringCapacityAdapter(redis, settings, "capacity-test", () => now, 100);
      const first = adapter.inspect();
      const second = adapter.inspect();
      await jest.advanceTimersByTimeAsync(100);
      await expect(first).resolves.toEqual({ status: "capacity-unavailable", retryAt: now + 60_000 });
      await expect(second).resolves.toMatchObject({ status: "capacity-unavailable" });
      expect(redis.get).toHaveBeenCalledTimes(1);
      expect(redis.eval).not.toHaveBeenCalled();
      const recovered = adapter.inspect();
      release(null);
      await expect(recovered).resolves.toEqual({ status: "available" });
    } finally {
      jest.useRealTimers();
    }
  });
});

it("honors an explicit personal ceiling rather than failing open during Redis downtime", async () => {
  const capacity = new RedisScoringCapacityAdapter(
    { get: async () => { throw new Error("offline"); }, eval: async () => { throw new Error("unexpected write"); } },
    scoringCapacitySettings({ mode: "self-hosted", model: "owner/model", dailyCalls: 2 }),
    "personal-test", () => start,
  );
  expect((await capacity.acquire({ requestId: "request", hasOffers: true })).allowed).toBe(false);
  await expect(capacity.inspect()).resolves.toMatchObject({ status: "capacity-unavailable" });
});

it("never writes a late admission after a stalled Redis read and restores admission on recovery", async () => {
  jest.useFakeTimers();
  try {
    let release!: (raw: string | null) => void;
    const redis = {
      get: jest.fn(() => new Promise<string | null>((resolve) => { release = resolve; })),
      eval: jest.fn(async () => 1),
    };
    const capacity = new RedisScoringCapacityAdapter(redis, publicMode, "admission", () => start);
    let expired: unknown;
    void capacity.acquire({ requestId: "first", hasOffers: true }).then((result) => { expired = result; });
    await jest.advanceTimersByTimeAsync(2_000);
    expect(expired).toEqual({ allowed: false, availability: { status: "capacity-unavailable", retryAt: start + 60_000 } });
    release(null);
    await jest.advanceTimersByTimeAsync(0);
    expect(redis.eval).not.toHaveBeenCalled();
    redis.get.mockResolvedValue(null);
    expect(await capacity.acquire({ requestId: "next", hasOffers: true })).toEqual({ allowed: true });
    expect(redis.eval).toHaveBeenCalledTimes(1);
  } finally { jest.useRealTimers(); }
});

it("does not finalize an expired probe even before a new visitor replaces it", async () => {
  const cutoff = start + 120_000;
  const redis = {
    get: jest.fn(async () => JSON.stringify({
      revision: 1, state: { dayKey: "2026-12-18", calls: 1, circuit: { state: "probing", id: "old", expiresAt: cutoff } },
    })),
    eval: jest.fn(async () => 1),
  };
  const capacity = new RedisScoringCapacityAdapter(redis, publicMode, "probe", () => cutoff + 1);
  expect(await capacity.finishProbe("old", 1)).toBe(false);
  expect(redis.eval).not.toHaveBeenCalled();
});

it("never opens the circuit on a 503 from an obsolete probe", async () => {
  const cutoff = start + 120_000;
  const redis = {
    get: jest.fn(async () => JSON.stringify({
      revision: 1, state: { dayKey: "2026-12-18", calls: 1, circuit: { state: "probing", id: "new", expiresAt: cutoff } },
    })),
    eval: jest.fn(async () => 1),
  };
  const capacity = new RedisScoringCapacityAdapter(redis, publicMode, "probe", () => start);
  expect(await capacity.overload("600", "old")).toBe(false);
  expect(redis.eval).not.toHaveBeenCalled();
  expect(await capacity.overload("30", "new")).toBe(true);
});

it("rejects a CAS that arrives at Redis after its client-side deadline", async () => {
  const key = `test:scoring-capacity:${randomUUID()}`;
  const redis = new Redis(redisUrl);
  const clients = {
    get: redis.get.bind(redis),
    eval: (async (...args: Parameters<typeof redis.eval>) => {
      await new Promise((resolve) => setTimeout(resolve, 1_600));
      return redis.eval(...args);
    }) as typeof redis.eval,
  };
  try {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const slow = new RedisScoringCapacityAdapter({
      ...clients,
      eval: ((...args: Parameters<typeof redis.eval>) => clients.eval(...args).finally(finish)) as typeof redis.eval,
    }, publicMode, key, () => start);
    expect((await slow.acquire({ requestId: "uncertain", hasOffers: true })).allowed).toBe(false);
    await finished;
    expect(await redis.get(key)).toBeNull();
    const healthy = new RedisScoringCapacityAdapter(redis, publicMode, key, () => start);
    expect((await healthy.acquire({ requestId: "confirmed", hasOffers: true })).allowed).toBe(true);
  } finally { await redis.del(key); await redis.quit(); }
});
