import {
  offerAvailability, recordOccurrence,
} from "./source-occurrence.js";
import type { OfferOccurrence } from "./source-occurrence.js";

const start = Date.parse("2026-12-18T14:00:00Z");
const h = 60 * 60 * 1000;
const ft = {
  source: "france-travail" as const,
  sourceOfferId: "123ABCD",
  jobId: "job-1",
  publicUrl: "https://candidat.francetravail.fr/offres/recherche/detail/123ABCD?utm_source=foo",
  observedAt: start,
};
const wttj = {
  source: "wttj-rss" as const,
  sourceOfferId: "guid-wttj",
  jobId: "job-1",
  publicUrl: "https://www.welcometothejungle.com/fr/companies/acme/jobs/dev_paris?utm_source=foo",
  observedAt: start + 1,
};
const active = (x: typeof ft | typeof wttj) => recordOccurrence(null, { ...x, kind: "listing-present" })!;

describe("source occurrence availability", () => {
  it("uses the other fresh source after a verified closure, including a saved job id", () => {
    const closed = recordOccurrence(active(ft), { ...ft, observedAt: start + 2, kind: "provider-confirmed-closed" })!;
    const restoredJob = { offerId: "job-1", score: 82 };
    const occurrences = [closed, active(wttj)].filter((row) => row.jobId === restoredJob.offerId);
    expect(offerAvailability(occurrences, start + 3)).toEqual({
      status: "active", source: "wttj-rss",
      url: "https://www.welcometothejungle.com/fr/companies/acme/jobs/dev_paris",
      observedAt: start + 1,
    });
    expect(restoredJob.score).toBe(82);
  });

  it("reports closed only when every occurrence is explicitly closed, not when another is unknown", () => {
    const closed = (x: typeof ft | typeof wttj) => recordOccurrence(active(x), {
      ...x, observedAt: start + 3, kind: "provider-confirmed-closed",
    })!;
    const unknown = recordOccurrence(null, { ...wttj, kind: "unverified" })!;
    expect(offerAvailability([closed(ft), unknown], start + 4)).toEqual({ status: "unverified" });
    expect(offerAvailability([closed(ft), closed(wttj)], start + 4)).toEqual({ status: "closed" });
    expect(offerAvailability([], start + 4)).toEqual({ status: "unverified" });
  });

  it("does not turn targeted-collection absence, transport failure, or stale evidence into closure", () => {
    const row = active(ft);
    expect(recordOccurrence(row, { kind: "not-observed" })).toBe(row);
    expect(offerAvailability([row], start + 47 * h)).toMatchObject({ status: "active", source: "france-travail" });
    expect(offerAvailability([row], start + 48 * h)).toEqual({ status: "unverified" });
    expect(recordOccurrence(row, { ...ft, observedAt: start + h, kind: "unverified" })).toBe(row);
  });

  it("uses observed order, protects same-instant closure and permits a later observed reopening", () => {
    const closed = recordOccurrence(active(ft), { ...ft, observedAt: start + 3, kind: "provider-confirmed-closed" })!;
    expect(recordOccurrence(closed, { ...ft, observedAt: start + 1, kind: "provider-confirmed-open" })).toBe(closed);
    expect(recordOccurrence(closed, { ...ft, observedAt: start + 3, kind: "listing-present" })).toBe(closed);
    const reopened = recordOccurrence(closed, { ...ft, observedAt: start + 4, kind: "provider-confirmed-open" })!;
    expect(offerAvailability([reopened], start + 3)).toEqual({ status: "unverified" });
    expect(offerAvailability([reopened], start + 5)).toMatchObject({ status: "active", source: "france-travail" });
  });

  it("refuses to merge observations belonging to a separate canonical job or stale source ID", () => {
    const row = active(ft);
    expect(() => recordOccurrence(row, { ...ft, jobId: "contract-cdd", kind: "listing-present" })).toThrow("another offer");
    expect(() => recordOccurrence(row, { ...ft, sourceOfferId: "different", kind: "listing-present" })).toThrow("another offer");
    expect(offerAvailability([row, { ...active(wttj), jobId: "contract-cdd" }], start + 5)).toEqual({ status: "unverified" });
  });

  it("never returns foreign, credential-bearing, redirect or loopback URLs", () => {
    const malformed = [
      "https://candidat.francetravail.fr.evil.example/offres/recherche/detail/123ABCD",
      "https://user:pass@candidat.francetravail.fr/offres/recherche/detail/123ABCD",
      "https://candidat.francetravail.fr/redirect?url=https://evil.example",
      "https://127.0.0.1/offres/recherche/detail/123ABCD",
      "javascript:alert(1)",
    ];
    for (const publicUrl of malformed) {
      const row = recordOccurrence(null, { ...ft, publicUrl, kind: "listing-present" }) as OfferOccurrence;
      expect(row.publicUrl).toBeNull();
      expect(offerAvailability([row], start + 1)).toEqual({ status: "unverified" });
    }
  });
});
