import express from "express";
import request from "supertest";
import { scoringCapacitySettings } from "../../../../domain/scoring-capacity.js";
import { RedisScoringCapacityAdapter } from "../../output/redis-scoring-capacity.adapter.js";
import { createScoringAvailabilityRouter } from "./scoring-availability.controller.js";
import type { ScoringAvailabilityReader } from "../../../../application/ports/scoring-availability.port.js";

const maybeIt = process.env.ALLOW_LOCAL_BIND === "1" ? it : it.skip;
const settings = scoringCapacitySettings({
  mode: "public", model: "test/model:free", dailyCalls: 4,
});
const now = Date.parse("2026-07-24T10:00:00.000Z");

function appWith(reader: ScoringAvailabilityReader) {
  const app = express();
  app.use("/api/scoring/availability", createScoringAvailabilityRouter(reader));
  return app;
}

describe("GET /api/scoring/availability", () => {
  maybeIt("announces the Paris reserve without writing to Redis or exposing quota details", async () => {
    const redis = {
      get: jest.fn(async () => JSON.stringify({
        revision: 1, state: { dayKey: "2026-07-24", calls: 2 },
      })),
      eval: jest.fn(async () => 1),
    };
    const reader = new RedisScoringCapacityAdapter(redis, settings, "capacity-test", () => now);
    const response = await request(appWith(reader)).get("/api/scoring/availability");
    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ status: "reserved", retryAt: "2026-07-24T12:00:00.000Z" });
    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(redis.eval).not.toHaveBeenCalled();
  });

  maybeIt("reports an available probe without taking its lease", async () => {
    const redis = {
      get: jest.fn(async () => JSON.stringify({
        revision: 1, state: { dayKey: "2026-07-24", calls: 0, circuit: { state: "open", resumeAt: now } },
      })),
      eval: jest.fn(async () => 1),
    };
    const reader = new RedisScoringCapacityAdapter(redis, settings, "capacity-test", () => now);
    const response = await request(appWith(reader)).get("/api/scoring/availability");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "checking", probeAvailable: true });
    expect(redis.eval).not.toHaveBeenCalled();
  });

  maybeIt("fails closed and sends Retry-After when public Redis is unavailable", async () => {
    const redis = {
      get: jest.fn(async () => { throw new Error("private redis details"); }),
      eval: jest.fn(async () => 1),
    };
    const reader = new RedisScoringCapacityAdapter(redis, settings, "capacity-test");
    const response = await request(appWith(reader)).get("/api/scoring/availability");
    expect(response.status).toBe(503);
    expect(response.headers["retry-after"]).toMatch(/^\d+$/);
    expect(response.body).toEqual({ status: "capacity-unavailable", retryAt: expect.any(String) });
    expect(response.text).not.toContain("private redis details");
    expect(redis.eval).not.toHaveBeenCalled();
  });
});
