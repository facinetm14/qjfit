import type {
  ApiCreateMatchResponse,
  ApiCvPreviewResponse,
  ApiMatchTicket,
  ApiRateLimitExceededResponse
} from '../types/match-api.js';

export type SubmitCvMatchResult =
  | { readonly kind: 'accepted'; readonly response: ApiCreateMatchResponse }
  | { readonly kind: 'rate-limited'; readonly response: ApiRateLimitExceededResponse }
  | { readonly kind: 'error'; readonly message: string };

export type FetchCvPreviewResult =
  | { readonly kind: 'ok'; readonly markdown: string }
  | { readonly kind: 'error'; readonly message: string };

const PREVIEW_ERROR_MESSAGE = 'Unable to preview your CV text. Please try again.';

export async function fetchCvPreview(file: File): Promise<FetchCvPreviewResult> {
  const formData = new FormData();
  formData.append('cv', file);

  try {
    const response = await fetch('/api/match/preview', { method: 'POST', body: formData });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      return { kind: 'error', message: body.error ?? PREVIEW_ERROR_MESSAGE };
    }
    const body = (await response.json()) as ApiCvPreviewResponse;
    return { kind: 'ok', markdown: body.markdown };
  } catch {
    return { kind: 'error', message: PREVIEW_ERROR_MESSAGE };
  }
}

export async function submitCvMatch(cv: File | string): Promise<SubmitCvMatchResult> {
  const request: RequestInit = { method: 'POST' };
  if (typeof cv === 'string') {
    request.headers = { 'Content-Type': 'text/plain; charset=utf-8' };
    request.body = cv;
  } else {
    const formData = new FormData();
    formData.append('cv', cv);
    request.body = formData;
  }
  const response = await fetch('/api/match', request);

  if (response.status === 429) {
    return { kind: 'rate-limited', response: (await response.json()) as ApiRateLimitExceededResponse };
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    return { kind: 'error', message: body.error ?? 'Unable to submit your CV. Please try again.' };
  }
  return { kind: 'accepted', response: (await response.json()) as ApiCreateMatchResponse };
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
