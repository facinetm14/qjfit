import type { SearchCriteria } from '../types/search-criteria.js';
import type { SavedRanking } from './saved-ranking.js';

export const MAX_EVALUATED_OFFERS = 1000;
const digest = /^[a-f0-9]{64}$/;
const encoder = new TextEncoder();
const encode = (value: readonly unknown[]) => encoder.encode(JSON.stringify(value));
const hex = (buffer: ArrayBuffer | Uint8Array): string =>
  Array.from(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer), n => n.toString(16).padStart(2, '0')).join('');

export interface IncrementalSubmission {
  readonly expectedRevision: string;
  readonly evaluatedOfferDigests: readonly string[];
}

export interface RankingContext {
  readonly rankingRevision: string;
  readonly contextDigest: string;
  readonly deviceKey: string;
  /** Ephemeral HMAC for rebinding if the API reports a different effective revision. */
  readonly payloadTag: string;
}

export async function makeRankingContext(
  crypto: Pick<Crypto, 'subtle' | 'getRandomValues'>,
  file: File,
  exactMarkdown: string,
  criteria: SearchCriteria,
  rankingRevision: string | null,
  previousDeviceKey?: string,
): Promise<RankingContext | null> {
  const role = criteria.targetRole?.trim();
  // Never guess the server's fallback from CV content; unknown context stays full.
  if (!role || !exactMarkdown.trim() || !rankingRevision || !digest.test(rankingRevision)) return null;
  try {
    const bytes = previousDeviceKey && digest.test(previousDeviceKey)
      ? Uint8Array.from(previousDeviceKey.match(/../g) ?? [], pair => Number.parseInt(pair, 16))
      : crypto.getRandomValues(new Uint8Array(32));
    const key = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const fileTag = hex(await crypto.subtle.sign('HMAC', key, await file.arrayBuffer()));
    const payloadTag = hex(await crypto.subtle.sign('HMAC', key, encode([
      'qjfit-incremental-payload-v2', fileTag, exactMarkdown, role,
      typeof criteria.minimumSalary === 'number' ? [criteria.minimumSalary, 'EUR_GROSS_ANNUAL_FIXED'] : null,
      criteria.remotePolicy ?? null,
    ])));
    const contextDigest = await signRevision(crypto.subtle, key, payloadTag, rankingRevision);
    return { rankingRevision, contextDigest, deviceKey: hex(bytes), payloadTag };
  } catch {
    return null;
  }
}

async function signRevision(subtle: SubtleCrypto, key: CryptoKey, payloadTag: string, revision: string): Promise<string> {
  return hex(await subtle.sign('HMAC', key, encode(['qjfit-incremental-context-v2', payloadTag, revision])));
}

export async function confirmRankingContext(
  subtle: SubtleCrypto,
  context: RankingContext,
  actualRevision: string | undefined,
): Promise<RankingContext | undefined> {
  if (!actualRevision || !digest.test(actualRevision)) return undefined;
  if (actualRevision === context.rankingRevision) return context;
  try {
    const bytes = Uint8Array.from(context.deviceKey.match(/../g) ?? [], pair => Number.parseInt(pair, 16));
    const key = await subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return { ...context, rankingRevision: actualRevision, contextDigest: await signRevision(subtle, key, context.payloadTag, actualRevision) };
  } catch {
    return undefined;
  }
}

export function incrementalSubmission(
  requestIncremental: boolean, snapshot: SavedRanking | null, context: RankingContext | null,
): IncrementalSubmission | undefined {
  if (
    !requestIncremental || !snapshot || !context ||
    snapshot.contextDigest !== context.contextDigest || snapshot.deviceKey !== context.deviceKey ||
    !snapshot.evaluatedOfferDigests?.length
  ) return undefined;
  return { expectedRevision: context.rankingRevision, evaluatedOfferDigests: snapshot.evaluatedOfferDigests };
}

export async function evaluatedOfferDigests(
  subtle: SubtleCrypto,
  results: readonly { readonly id: string; readonly conditionsVersion?: string }[],
  previouslyEvaluated: readonly string[] = [],
): Promise<readonly string[] | undefined> {
  const current = await Promise.all(results.flatMap(({ id, conditionsVersion }) =>
    conditionsVersion && digest.test(conditionsVersion)
      ? [subtle.digest('SHA-256', encode([id, conditionsVersion])).then(hex)] : [],
  ));
  const combined = [...new Set([...previouslyEvaluated, ...current])];
  // Never silently truncate; at this point the ranking can still be saved, without a ledger.
  return combined.length <= MAX_EVALUATED_OFFERS ? combined : undefined;
}
