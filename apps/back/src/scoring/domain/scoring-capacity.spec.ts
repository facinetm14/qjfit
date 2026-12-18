import {
  acquireScoringCall,
  inspectScoringAvailability,
  parisCapacityWindow,
  recordProbeResult,
  recordProviderOverload,
  retryAfterTime,
  scoringCapacitySettings,
} from "./scoring-capacity.js";
import type { ScoringCapacityState } from "./scoring-capacity.js";

const instant = (value: string) => Date.parse(value);
const publicMode = scoringCapacitySettings({ mode: "public", model: "owner/model:free", dailyCalls: 5 });

describe("shared scoring capacity", () => {
  it("uses 14:00 Paris and local midnight even on clock-change days", () => {
    expect(parisCapacityWindow(instant("2026-03-29T00:10:00Z"))).toEqual({
      dayKey: "2026-03-29",
      reserveUntil: instant("2026-03-29T12:00:00Z"),
      nextDayAt: instant("2026-03-29T22:00:00Z"),
    });
    expect(parisCapacityWindow(instant("2026-10-25T00:10:00Z"))).toEqual({
      dayKey: "2026-10-25",
      reserveUntil: instant("2026-10-25T13:00:00Z"),
      nextDayAt: instant("2026-10-25T23:00:00Z"),
    });
  });

  it("holds at least half the call budget until 14:00 and releases all unused calls then", () => {
    const morning = instant("2026-12-18T12:59:59Z");
    const afternoon = instant("2026-12-18T13:00:00Z");
    let state: ScoringCapacityState | null = null;
    for (let i = 0; i < 2; i += 1) {
      const decision = acquireScoringCall(state, publicMode, { now: morning, requestId: String(i), hasOffers: true });
      expect(decision.allowed).toBe(true);
      state = decision.state;
    }
    expect(inspectScoringAvailability(state, publicMode, morning)).toEqual({ status: "reserved", retryAt: afternoon });
    expect(inspectScoringAvailability(state, publicMode, afternoon)).toEqual({ status: "available" });
    for (let i = 2; i < 5; i += 1) {
      const decision = acquireScoringCall(state, publicMode, { now: afternoon, requestId: String(i), hasOffers: true });
      expect(decision.allowed).toBe(true);
      state = decision.state;
    }
    expect(inspectScoringAvailability(state, publicMode, afternoon)).toEqual({
      status: "daily-limit", retryAt: instant("2026-12-18T23:00:00Z"),
    });
    expect(inspectScoringAvailability(state, publicMode, instant("2026-12-18T23:00:00Z"))).toEqual({ status: "available" });
  });

  it("accepts Retry-After seconds or HTTP dates and does not shorten a shared cooldown", () => {
    const now = instant("2026-12-18T14:00:00Z");
    expect(retryAfterTime("120", now)).toBe(now + 120_000);
    expect(retryAfterTime("Fri, 18 Dec 2026 14:04:00 GMT", now)).toBe(now + 240_000);
    expect(retryAfterTime("0", now)).toBe(now);
    expect(retryAfterTime("garbage", now)).toBe(now + 60_000);
    const open = recordProviderOverload(null, "120", now);
    expect(inspectScoringAvailability(recordProviderOverload(open, "5", now + 1_000), publicMode, now)).toEqual({
      status: "suspended", retryAt: now + 120_000,
    });
  });

  it("only acquires one recovery probe and requires at least one candidate offer", () => {
    const now = instant("2026-12-18T14:00:00Z");
    const open = recordProviderOverload(null, null, now);
    const ready = now + 60_000;
    expect(inspectScoringAvailability(open, publicMode, ready)).toEqual({ status: "checking", probeAvailable: true });
    const empty = acquireScoringCall(open, publicMode, { now: ready, requestId: "empty", hasOffers: false });
    expect(empty.allowed).toBe(false);
    expect(empty.state.calls).toBe(0);
    const probe = acquireScoringCall(open, publicMode, { now: ready, requestId: "probe", hasOffers: true });
    expect(probe.allowed).toBe(true);
    expect(probe.state.calls).toBe(1);
    const competing = acquireScoringCall(probe.state, publicMode, { now: ready, requestId: "other", hasOffers: true });
    expect(competing.allowed).toBe(false);
    expect(competing.state.calls).toBe(1);
    const stale = recordProbeResult(probe.state, { now: ready, probeId: "other", validScores: 1 });
    expect(stale).toEqual(probe.state);
    const partial = recordProbeResult(probe.state, { now: ready, probeId: "probe", validScores: 1 });
    expect(inspectScoringAvailability(partial, publicMode, ready)).toEqual({ status: "available" });
  });

  it("restarts the cooldown after a failed probe, preserving counted provider attempts across outcomes", () => {
    const now = instant("2026-12-18T14:00:00Z");
    const open = recordProviderOverload(null, null, now);
    const ready = now + 60_000;
    const probe = acquireScoringCall(open, publicMode, { now: ready, requestId: "probe", hasOffers: true });
    const overloaded = recordProviderOverload(probe.state, "180", ready);
    const staleSuccess = recordProbeResult(overloaded, { now: ready, probeId: "probe", validScores: 1 });
    expect(staleSuccess).toEqual(overloaded);
    expect(overloaded.calls).toBe(1);
    expect(inspectScoringAvailability(overloaded, publicMode, ready)).toEqual({ status: "suspended", retryAt: ready + 180_000 });
    expect(recordProbeResult(probe.state, { now: ready, probeId: "probe", validScores: 0 }).calls).toBe(1);
    expect(inspectScoringAvailability(probe.state, publicMode, ready + 120_000)).toEqual({
      status: "checking", probeAvailable: true,
    });
  });

  it("keeps a cooldown across midnight while resetting the daily call counter", () => {
    const before = instant("2026-12-18T22:59:00Z");
    const state = recordProviderOverload({ dayKey: "2026-12-18", calls: 5 }, "120", before);
    expect(inspectScoringAvailability(state, publicMode, before + 60_000)).toEqual({
      status: "suspended", retryAt: before + 120_000,
    });
    const probe = acquireScoringCall(state, publicMode, { now: before + 120_000, requestId: "new-day", hasOffers: true });
    expect(probe.state.dayKey).toBe("2026-12-19");
    expect(probe.state.calls).toBe(1);
  });

  it("requires a pinned free model publicly and leaves IP quotas and the reserve opt-in when self-hosted", () => {
    expect(() => scoringCapacitySettings({ mode: "public", model: "owner/paid" })).toThrow("pinned :free");
    expect(() => scoringCapacitySettings({ mode: "self-hosted", model: "owner/paid", reserveUntilAfternoon: true })).toThrow("daily call limit");
    expect(scoringCapacitySettings({ mode: "self-hosted", model: "owner/paid" })).toEqual({
      dailyCalls: null, reserveUntilAfternoon: false, ipQuotaEnabled: false, publicZeroBudget: false,
    });
    const personal = scoringCapacitySettings({ mode: "self-hosted", model: "owner/paid", dailyCalls: 10, ipQuotaEnabled: true, reserveUntilAfternoon: true });
    expect(personal).toEqual({
      dailyCalls: 10, reserveUntilAfternoon: true, ipQuotaEnabled: true, publicZeroBudget: false,
    });
  });
});
