import type { IncrementalSubmission } from "./incremental-match.js";
import type {
  ApiCreateMatchResponse,
  ApiCvPreviewResponse,
  ApiMatchTicket,
  ApiRateLimitExceededResponse
} from '../types/match-api.js';
import type { SearchCriteria } from '../types/search-criteria.js';

export type SubmitCvMatchResult =
  | { readonly kind: 'accepted'; readonly response: ApiCreateMatchResponse }
  | { readonly kind: 'rate-limited'; readonly response: ApiRateLimitExceededResponse }
  | { readonly kind: 'unconfirmed' }
  | { readonly kind: 'error'; readonly message: string };

export type FetchCvPreviewResult =
  | ({ readonly kind: 'ok' } & ApiCvPreviewResponse)
  | { readonly kind: 'error'; readonly message: string };

const PREVIEW_ERROR_MESSAGE = 'Unable to preview your CV text. Please try again.';

export async function fetchCvPreview(file: File, signal?: AbortSignal): Promise<FetchCvPreviewResult> {
  const formData = new FormData();
  formData.append('cv', file);

  try {
    const response = await fetch('/api/match/preview', {
      method: 'POST', body: formData, ...(signal ? { signal } : {})
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      return { kind: 'error', message: body.error ?? PREVIEW_ERROR_MESSAGE };
    }
    const body = (await response.json()) as ApiCvPreviewResponse;
    return { kind: 'ok', markdown: body.markdown, targetRole: body.targetRole ?? null };
  } catch {
    return { kind: 'error', message: PREVIEW_ERROR_MESSAGE };
  }
}

export async function fetchRankingRevision(): Promise<string | null> {
  try {
    const response = await fetch('/api/match/ranking-context', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    const context = (await response.json()) as { revision?: unknown };
    return typeof context.revision === 'string' && /^[a-f0-9]{64}$/.test(context.revision) ? context.revision : null;
  } catch {
    return null;
  }
}

export async function submitCvMatch(cv: File | string, criteria: SearchCriteria = {}, requestId?: string, incremental?: IncrementalSubmission): Promise<SubmitCvMatchResult> {
  const fields = {
    targetRole: criteria.targetRole?.trim() || undefined,
    publishedWithinHours: criteria.publishedWithinHours,
    remotePolicy: criteria.remotePolicy,
    minimumSalary: criteria.minimumSalary
  };
  const request: RequestInit = { method: 'POST' };
  if (typeof cv === 'string' && !incremental && Object.values(fields).every(value => value === undefined)) {
    request.headers = { 'Content-Type': 'text/plain; charset=utf-8' };
    request.body = cv;
  } else {
    const formData = new FormData();
    formData.append(typeof cv === 'string' ? 'cvMarkdown' : 'cv', cv);
    for (const [name, value] of Object.entries(fields)) {
      if (value !== undefined) formData.append(name, String(value));
    }
    if (incremental && typeof cv === 'string') formData.append('incremental', JSON.stringify(incremental));
    request.body = formData;
  }
  if (requestId) {
    const headers = new Headers(request.headers);
    headers.set('Idempotency-Key', requestId);
    request.headers = headers;
  }
  let response: Response;
  try {
    response = await fetch('/api/match', request);
  } catch {
    return { kind: 'unconfirmed' };
  }

  if (requestId && response.status >= 500) return { kind: 'unconfirmed' };

  if (response.status === 429) {
    return { kind: 'rate-limited', response: (await response.json()) as ApiRateLimitExceededResponse };
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    return { kind: 'error', message: body.error ?? 'Unable to submit your CV. Please try again.' };
  }
  try {
    return { kind: 'accepted', response: (await response.json()) as ApiCreateMatchResponse };
  } catch {
    return { kind: 'unconfirmed' };
  }
}

export type FetchMatchTicketResult =
  | { readonly kind: 'ok'; readonly ticket: ApiMatchTicket }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'error' };

export async function fetchMatchTicket(ticketId: string): Promise<FetchMatchTicketResult> {
  const response = await fetch(`/api/match/${ticketId}`);
  if (response.status === 404) {
    return { kind: 'not-found' };
  }
  if (!response.ok) {
    return { kind: 'error' };
  }
  return { kind: 'ok', ticket: (await response.json()) as ApiMatchTicket };
}
