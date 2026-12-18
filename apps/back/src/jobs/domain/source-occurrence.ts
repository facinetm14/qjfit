/**
 * Positive listing evidence can age out into "unverified"; a missing item
 * or a failed fetch is not evidence that any source closed an offer.
 */
const DEFAULT_ACTIVE_WINDOW_MS = 48 * 60 * 60 * 1000;

export type OfferSource = "france-travail" | "wttj-rss";

export function knownOfferSource(value: string): value is OfferSource {
  return value === "france-travail" || value === "wttj-rss";
}
type PositiveEvidence = "listing-present" | "provider-confirmed-open";
type ClosedEvidence = "provider-confirmed-closed";

export interface OfferOccurrence {
  readonly jobId: string;
  readonly source: OfferSource;
  readonly sourceOfferId: string;
  readonly publicUrl: string | null;
  readonly evidence: PositiveEvidence | ClosedEvidence | "unverified";
  readonly observedAt: number;
}

export type OccurrenceObservation =
  | { readonly kind: "not-observed" }
  | (Omit<OfferOccurrence, "evidence"> & { readonly kind: OfferOccurrence["evidence"] });

export type OfferAvailability =
  | { readonly status: "active"; readonly source: OfferSource; readonly url: string; readonly observedAt: number }
  | { readonly status: "unverified" | "closed" };

const evidencePriority: Record<OfferOccurrence["evidence"], number> = {
  "unverified": -1,
  "listing-present": 0,
  "provider-confirmed-open": 1,
  "provider-confirmed-closed": 2,
};

function publicSourceUrl(source: OfferSource, value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
    const host = url.hostname;
    const isProvider = source === "france-travail"
      ? host === "francetravail.fr" || host === "candidat.francetravail.fr"
      : host === "welcometothejungle.com" || host === "www.welcometothejungle.com";
    if (!isProvider) return null;
    const isOfferPath = source === "france-travail"
      ? /^\/offres\/recherche\/detail\/[a-z\d-]+\/?$/i.test(url.pathname)
      : /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?companies\/[^/]+\/jobs\/[^/]+\/?$/i.test(url.pathname);
    if (!isOfferPath) return null;
    // Status reads only return an official public link. There is no backend
    // fetch of a visitor-supplied URL and no need to retain tracking values.
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

export function recordOccurrence(
  previous: OfferOccurrence | null,
  observed: OccurrenceObservation,
): OfferOccurrence | null {
  if (observed.kind === "not-observed") return previous;
  if (!observed.jobId || !observed.sourceOfferId ||
      !Number.isSafeInteger(observed.observedAt) || observed.observedAt < 0) return previous;
  if (previous && (
    previous.jobId !== observed.jobId || previous.source !== observed.source ||
    previous.sourceOfferId !== observed.sourceOfferId
  )) {
    throw new Error("Cannot replace another offer occurrence");
  }
  if (previous && (observed.kind === "unverified" || previous.observedAt > observed.observedAt ||
      (previous.observedAt === observed.observedAt &&
        evidencePriority[previous.evidence] >= evidencePriority[observed.kind]))) {
    return previous;
  }

  return {
    jobId: observed.jobId,
    source: observed.source,
    sourceOfferId: observed.sourceOfferId,
    publicUrl: publicSourceUrl(observed.source, observed.publicUrl) ??
      publicSourceUrl(observed.source, previous?.publicUrl ?? null),
    evidence: observed.kind,
    observedAt: observed.observedAt,
  };
}

export function offerAvailability(
  occurrences: readonly OfferOccurrence[],
  now: number,
  activeWindowMs = DEFAULT_ACTIVE_WINDOW_MS,
): OfferAvailability {
  if (!Number.isFinite(now) || !Number.isFinite(activeWindowMs) || activeWindowMs <= 0 ||
      occurrences.length === 0 ||
      occurrences.some((row) => row.jobId !== occurrences[0]?.jobId)) {
    return { status: "unverified" };
  }

  if (occurrences.every((row) =>
    row.evidence === "provider-confirmed-closed" && row.observedAt <= now,
  )) return { status: "closed" };

  const freshLinks = occurrences.flatMap((row) => {
    const age = now - row.observedAt;
    if (row.evidence === "provider-confirmed-closed" || row.evidence === "unverified" || age < 0 || age >= activeWindowMs) return [];
    const url = publicSourceUrl(row.source, row.publicUrl);
    return url ? [{ source: row.source, url, observedAt: row.observedAt }] : [];
  });
  const selected = freshLinks.sort((a, b) =>
    b.observedAt - a.observedAt || a.source.localeCompare(b.source) || a.url.localeCompare(b.url),
  )[0];
  return selected ? { status: "active", ...selected } : { status: "unverified" };
}
