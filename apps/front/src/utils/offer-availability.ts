export type OfferSource = 'france-travail' | 'wttj-rss';

export type OfferAvailability =
  | { readonly status: 'active'; readonly source: OfferSource; readonly url: string }
  | { readonly status: 'closed' | 'unverified' };

export const OFFER_ID = /^[A-Za-z0-9_-]{1,128}$/u;

export function officialOfferLink(source: OfferSource, value: string): string | null {
  if (!/^https:\/\//iu.test(value) || value.length > 2048 || /[\s\\]/u.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const valid = source === 'france-travail'
      ? ['francetravail.fr', 'candidat.francetravail.fr'].includes(url.hostname) &&
        /^\/offres\/recherche\/detail\/[a-z\d-]+\/?$/iu.test(url.pathname)
      : source === 'wttj-rss' && ['welcometothejungle.com', 'www.welcometothejungle.com'].includes(url.hostname) &&
        /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?companies\/[a-z\d_-]+\/jobs\/[a-z\d_-]+\/?$/iu.test(url.pathname);
    if (!valid) return null;
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

export function availableOfferLink(availability: OfferAvailability | undefined) {
  if (availability?.status !== 'active') return null;
  const href = officialOfferLink(availability.source, availability.url);
  return href ? { href, source: availability.source } : null;
}

export function readAvailability(payload: unknown, requested: readonly string[]): ReadonlyMap<string, OfferAvailability> {
  const byId = new Map<string, OfferAvailability>();
  if (typeof payload !== 'object' || payload === null || !('offers' in payload) || !Array.isArray(payload.offers)) return byId;
  const allowed = new Set(requested);
  for (const raw of payload.offers) {
    if (typeof raw !== 'object' || raw === null) continue;
    const { id, status, source, url } = raw as Record<string, unknown>;
    if (typeof id !== 'string' || !allowed.has(id) || byId.has(id)) continue;
    if (status === 'closed') byId.set(id, { status });
    else if (status === 'active' && (source === 'france-travail' || source === 'wttj-rss') && typeof url === 'string') {
      const safe = officialOfferLink(source, url);
      byId.set(id, safe ? { status, source, url: safe } : { status: 'unverified' });
    } else byId.set(id, { status: 'unverified' });
  }
  return byId;
}
