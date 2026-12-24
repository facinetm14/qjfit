import { describe, expect, it } from "vitest";
import {
  forgetRanking, readRanking, saveRanking, SAVED_RANKING_KEY, SAVED_RANKING_TTL_MS,
} from "./saved-ranking.js";
import type { SavedRankingInput, SavedRankingOffer } from "./saved-ranking.js";

const start = Date.parse("2026-12-18T14:00:00Z");
const publicOffer: SavedRankingOffer = {
  source: "wttj-rss", offerId: "WTTJ-1", title: "Backend Developer",
  company: "Example", location: "Paris", score: 82, contract: "CDI", remote: "Hybrid",
};
const input: SavedRankingInput = {
  analysedAt: new Date(start - 42_000).toISOString(),
  offers: [publicOffer],
  contextDigest: "a".repeat(64),
  evaluatedOfferDigests: ["b".repeat(64)],
};

function fixture() {
  const values = new Map<string, string>([["unrelated-pref", "keep"]]);
  let writes = 0;
  return {
    values,
    writes: () => writes,
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { writes += 1; values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    },
  };
}

describe("local saved ranking", () => {
  it("only keeps approved offer facts and no raw CV, ticket, links or AI text", () => {
    const { storage, values } = fixture();
    const detailed = {
      ...input,
      cvMarkdown: "PRIVATE_CV",
      ticketId: "PRIVATE_TICKET",
      pairingToken: "PRIVATE_PAIRING",
      offers: [{ ...publicOffer, citation: "PRIVATE_QUOTE", details: "PRIVATE_DETAILS",
        summary: "PRIVATE_SUMMARY", reasons: ["PRIVATE_REASON"], gaps: ["PRIVATE_GAP"],
        url: "https://example.test/?token=PRIVATE_URL", full: "PRIVATE_RAW" }],
    };
    expect(readRanking(storage, start)).toBeNull();
    expect(saveRanking(storage, detailed, start)).toBe(true);
    expect(values.get(SAVED_RANKING_KEY)).not.toContain("PRIVATE_");
    expect(readRanking(storage, start + 1)).toEqual({
      ...input, version: 1, savedAt: new Date(start).toISOString(),
    });
  });

  it("does not revive a pre-removal snapshot even if its canonical source was WTTJ", () => {
    const { storage, values } = fixture();
    const old = JSON.stringify({ ...input, version: 1, savedAt: new Date(start).toISOString() });
    values.set("qjfit.saved-ranking.v1", old);
    expect(readRanking(storage, start + 1)).toBeNull();
    expect(values.get("qjfit.saved-ranking.v1")).toBe(old);
  });

  it("hides withdrawn source records without deleting the local snapshot or reusing its ledger", () => {
    const { storage, values } = fixture();
    const legacy = { ...publicOffer, source: "france-travail" as const, offerId: "FT-1" };
    expect(saveRanking(storage, { ...input, offers: [legacy, publicOffer] }, start)).toBe(true);
    const before = values.get(SAVED_RANKING_KEY);
    const current = readRanking(storage, start + 1);
    expect(current?.offers).toEqual([publicOffer]);
    expect(current?.evaluatedOfferDigests).toBeUndefined();
    expect(values.get(SAVED_RANKING_KEY)).toEqual(before);
  });

  it("preserves order and independently displays the original analysis date", () => {
    const { storage } = fixture();
    const offers = [publicOffer, { ...publicOffer, offerId: "FT-2", score: 91 }];
    expect(saveRanking(storage, { ...input, offers }, start + 10_000)).toBe(true);
    const restored = readRanking(storage, start + 12_000);
    expect(restored?.analysedAt).toBe(input.analysedAt);
    expect(restored?.savedAt).toBe(new Date(start + 10_000).toISOString());
    expect(restored?.offers).toEqual(offers);
  });

  it("expires all data at 30 days and never renews by reading", () => {
    const { storage, values, writes } = fixture();
    expect(saveRanking(storage, input, start)).toBe(true);
    expect(readRanking(storage, start + SAVED_RANKING_TTL_MS - 1)).not.toBeNull();
    expect(writes()).toBe(1);
    expect(readRanking(storage, start + SAVED_RANKING_TTL_MS)).toBeNull();
    expect(values.has(SAVED_RANKING_KEY)).toBe(false);
    expect(values.get("unrelated-pref")).toBe("keep");
  });

  it("renews only on an explicit successful save, not on parsing or rehydration", () => {
    const { storage } = fixture();
    expect(saveRanking(storage, input, start)).toBe(true);
    const next = start + SAVED_RANKING_TTL_MS - 1;
    expect(saveRanking(storage, input, next)).toBe(true);
    expect(readRanking(storage, start + SAVED_RANKING_TTL_MS)).not.toBeNull();
    expect(readRanking(storage, next + SAVED_RANKING_TTL_MS)).toBeNull();
  });

  it("erases the ranking, tracked identity and dates with one remove only", () => {
    const { storage, values } = fixture();
    expect(saveRanking(storage, input, start)).toBe(true);
    expect(forgetRanking(storage)).toBe(true);
    expect([...values.entries()]).toEqual([["unrelated-pref", "keep"]]);
    expect(readRanking(storage, start)).toBeNull();
  });

  it("rejects raw fingerprint/tracking values and removes contaminated snapshots without renewals", () => {
    const { storage, values } = fixture();
    expect(saveRanking(storage, { ...input, contextDigest: "PRIVATE_CV" }, start)).toBe(false);
    expect(saveRanking(storage, { ...input, evaluatedOfferDigests: ["PRIVATE_TICKET"] }, start)).toBe(false);
    expect(saveRanking(storage, input, start)).toBe(true);
    const raw = JSON.parse(values.get(SAVED_RANKING_KEY)!);
    raw.offers[0].citation = "PRIVATE_CV";
    values.set(SAVED_RANKING_KEY, JSON.stringify(raw));
    expect(readRanking(storage, start)).toBeNull();
    expect(values.has(SAVED_RANKING_KEY)).toBe(false);
  });

  it("does not prevent analysis when the browser denies storage", () => {
    const fail = (): never => { throw new Error("storage blocked"); };
    const storage = { getItem: fail, setItem: fail, removeItem: fail };
    expect(saveRanking(storage, input, start)).toBe(false);
    expect(readRanking(storage, start)).toBeNull();
    expect(forgetRanking(storage)).toBe(false);
  });
});
