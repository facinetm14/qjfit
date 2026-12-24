import type { MatchedJob } from '../types/job.js';

// One origin-local record. Never put a CV, ticket credentials, or model
// output in this store; saved cards only need public offer facts and a score.
export const SAVED_RANKING_KEY = "qjfit.saved-ranking.v1";
export const SAVED_RANKING_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_STORAGE_CHARS = 512_000;
const MAX_OFFERS = 1000;

type StorageAccess = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Contract = "CDI" | "CDD" | "Freelance" | "Internship" | "Apprenticeship" | "Other";
type Remote = "Full" | "Hybrid" | "OnSite" | "Unknown";
type Source = "france-travail" | "wttj-rss";

export interface SavedRankingOffer {
  /** The public offer identifier only; never a match ticket identifier. */
  readonly offerId: string;
  readonly source: Source;
  readonly title: string;
  readonly company: string;
  readonly location: string;
  readonly contract: Contract;
  readonly remote: Remote;
  readonly score: number;
  readonly publishedAt?: string;
  /** Optional non-secret version of the public job conditions, for #51. */
  readonly conditionsVersion?: string;
}

export interface SavedRankingInput {
  readonly analysedAt: string;
  readonly offers: readonly SavedRankingOffer[];
  /** Device-local HMAC of the effective context, never a bare CV digest. */
  readonly contextDigest?: string;
  readonly deviceKey?: string;
  /** SHA-256 digests of evaluated public offer identities and versions. */
  readonly evaluatedOfferDigests?: readonly string[];
}

export interface SavedRanking extends SavedRankingInput {
  readonly version: 1;
  readonly savedAt: string;
}

const sources = new Set<unknown>(["france-travail", "wttj-rss"]);
const contracts = new Set<unknown>(["CDI", "CDD", "Freelance", "Internship", "Apprenticeship", "Other"]);
const remotes = new Set<unknown>(["Full", "Hybrid", "OnSite", "Unknown"]);
const offerFields = new Set(["offerId", "source", "title", "company", "location", "contract", "remote", "score", "publishedAt", "conditionsVersion"]);
const snapshotFields = new Set(["version", "analysedAt", "savedAt", "offers", "contextDigest", "deviceKey", "evaluatedOfferDigests"]);

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function safeText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= limit &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function canonicalDate(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 30 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const canonical = new Date(time).toISOString();
  return canonical.slice(0, 10) === value.slice(0, 10) ? canonical : null;
}

function digest(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function projectOffer(value: unknown, strict: boolean): SavedRankingOffer | null {
  const x = record(value);
  if (!x || (strict && Object.keys(x).some((key) => !offerFields.has(key)))) return null;
  const { offerId, source, title, company, location, contract, remote, score, publishedAt, conditionsVersion } = x;
  if (typeof offerId !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(offerId) ||
      !sources.has(source) || !contracts.has(contract) || !remotes.has(remote) ||
      !safeText(title, 300) || !safeText(company, 200) || !safeText(location, 200) ||
      typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > 100) return null;
  const published = publishedAt === undefined ? undefined : canonicalDate(publishedAt);
  if (published === null || (conditionsVersion !== undefined && !digest(conditionsVersion))) return null;
  return {
    offerId, source: source as Source, title, company, location,
    contract: contract as Contract, remote: remote as Remote, score,
    ...(published !== undefined ? { publishedAt: published } : {}),
    ...(conditionsVersion !== undefined ? { conditionsVersion } : {}),
  };
}

function snapshot(
  value: unknown, savedAtMs: number, now: number, strict: boolean,
): SavedRanking | null {
  const x = record(value);
  if (!x || !Number.isFinite(now) || !Number.isFinite(savedAtMs) || savedAtMs > now ||
      now - savedAtMs >= SAVED_RANKING_TTL_MS ||
      (strict && Object.keys(x).some((key) => !snapshotFields.has(key)))) return null;
  const analysedAt = canonicalDate(x.analysedAt);
  if (!analysedAt || Date.parse(analysedAt) > savedAtMs ||
      !Array.isArray(x.offers) || x.offers.length > MAX_OFFERS) return null;
  const offers: SavedRankingOffer[] = [];
  for (const raw of x.offers) {
    const offer = projectOffer(raw, strict);
    if (!offer) return null;
    offers.push(offer);
  }
  const { contextDigest, deviceKey, evaluatedOfferDigests } = x;
  if (deviceKey !== undefined && (!contextDigest || !digest(deviceKey))) return null;
  if (contextDigest !== undefined && !digest(contextDigest)) return null;
  if (evaluatedOfferDigests !== undefined &&
      (!contextDigest || !Array.isArray(evaluatedOfferDigests) ||
        evaluatedOfferDigests.length > MAX_OFFERS || !evaluatedOfferDigests.every(digest))) return null;
  return {
    version: 1,
    savedAt: new Date(savedAtMs).toISOString(),
    analysedAt,
    offers,
    ...(contextDigest !== undefined ? { contextDigest } : {}),
    ...(deviceKey !== undefined ? { deviceKey } : {}),
    ...(evaluatedOfferDigests !== undefined ? { evaluatedOfferDigests: [...new Set(evaluatedOfferDigests)] } : {}),
  };
}

export function forgetRanking(storage: StorageAccess): boolean {
  try {
    storage.removeItem(SAVED_RANKING_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Call only after explicit visitor action. Replaces the whole record in one write. */
export function saveRanking(storage: StorageAccess, input: SavedRankingInput, now = Date.now()): boolean {
  try {
    const projected = snapshot(input, now, now, false);
    if (!projected) return false;
    const raw = JSON.stringify(projected);
    if (raw.length > MAX_STORAGE_CHARS) return false;
    storage.setItem(SAVED_RANKING_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

/** Reading never refreshes TTL. A corrupt or expired record is removed as one unit. */
export function readRanking(storage: StorageAccess, now = Date.now()): SavedRanking | null {
  try {
    const raw = storage.getItem(SAVED_RANKING_KEY);
    if (raw === null) return null;
    const parsed: unknown = raw.length <= MAX_STORAGE_CHARS ? JSON.parse(raw) : null;
    const data = record(parsed);
    const savedAt = data?.version === 1 ? canonicalDate(data.savedAt) : null;
    const valid = savedAt ? snapshot(data, Date.parse(savedAt), now, true) : null;
    if (valid) {
      const offers = valid.offers.filter(offer => offer.source !== "france-travail");
      if (offers.length === valid.offers.length) return valid;
      if (!offers.length) return null;
      // Do not renew TTL or transform the historical record in storage. Old
      // incremental digests no longer describe the active candidate set.
      return { version: 1, savedAt: valid.savedAt, analysedAt: valid.analysedAt, offers };
    }
  } catch {
    // Invalid/unavailable storage must not block a fresh analysis.
  }
  forgetRanking(storage);
  return null;
}

/**
 * Compare snapshots across tabs without treating a matching CV/context as
 * evidence of the same ledger. Used in memory only, never on the wire.
 */
export function rankingSnapshotIdentity(snapshot: SavedRanking | null): string | null {
  return snapshot === null ? null : JSON.stringify(snapshot);
}

/** App boundary: only public offer facts and the order used by the live ranking. */
export function projectRankingOffers(jobs: readonly MatchedJob[]): SavedRankingOffer[] | null {
  const output: SavedRankingOffer[] = [];
  const sorted = [...jobs].sort((a, b) =>
    (b.rankingScore ?? b.score) - (a.rankingScore ?? a.score) || b.score - a.score,
  );
  for (const job of sorted) {
    if (job.source === "france-travail") continue;
    const version = "conditionsVersion" in job ? job.conditionsVersion : undefined;
    const projected = projectOffer({
      offerId: job.id, source: job.source, title: job.title, company: job.company,
      location: job.location, contract: job.contract, remote: job.remote, score: job.score,
      ...(job.publishedAt ? { publishedAt: job.publishedAt } : {}),
      ...(digest(version) ? { conditionsVersion: version } : {}),
    }, true);
    if (!projected) return null;
    output.push(projected);
  }
  return output;
}
