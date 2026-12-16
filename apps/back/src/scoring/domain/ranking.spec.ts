import { DEFAULT_DECAY_DAYS, computeRankingScore, daysSince } from "./ranking.js";

describe("daysSince", () => {
  it("returns 0 for the same instant", () => {
    const now = new Date("2026-07-24T00:00:00.000Z");
    expect(daysSince(now, now)).toBe(0);
  });

  it("returns whole days elapsed", () => {
    const from = new Date("2026-07-10T00:00:00.000Z");
    const now = new Date("2026-07-24T00:00:00.000Z");
    expect(daysSince(from, now)).toBe(14);
  });
});

describe("computeRankingScore", () => {
  it("keeps the raw score for today and future dates", () => {
    expect(computeRankingScore(80, 0)).toBe(80);
    expect(computeRankingScore(80, -2)).toBe(80);
  });

  it("preserves a 78 vs 55 lead even after a long time", () => {
    expect(computeRankingScore(78, 365)).toBeCloseTo(73);
    expect(computeRankingScore(78, 365)).toBeGreaterThan(computeRankingScore(55, 0));
  });

  it("lets freshness decide between close scores", () => {
    expect(computeRankingScore(76, 0)).toBeGreaterThan(computeRankingScore(78, 22));
  });

  it("respects a configurable decay period and never goes below zero", () => {
    expect(computeRankingScore(100, DEFAULT_DECAY_DAYS)).toBeCloseTo(100 - 5 * (1 - Math.exp(-1)));
    expect(computeRankingScore(100, 7, 7)).toBeCloseTo(100 - 5 * (1 - Math.exp(-1)));
    expect(computeRankingScore(2, 365)).toBe(0);
  });
});
