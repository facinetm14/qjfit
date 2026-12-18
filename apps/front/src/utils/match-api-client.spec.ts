import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCvPreview, fetchMatchTicket, submitCvMatch } from './match-api-client.js';
import type { ApiScoredJob } from '../types/match-api.js';

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  };
}

function pdfFile(): File {
  return new File(['%PDF-1.4 fake cv'], 'cv.pdf', { type: 'application/pdf' });
}

function scoredJobFixture(overrides: Partial<ApiScoredJob> = {}): ApiScoredJob {
  return {
    job: {
      id: 'job-1',
      title: 'Backend Engineer',
      company: 'Acme',
      location: 'Paris',
      contractType: 'CDI',
      remotePolicy: 'Full',
      description: 'Full description',
      url: 'https://example.com/job-1',
      source: 'france-travail',
      sourceJobId: 'FT-1',
      dedupKey: 'dedup-1',
      fetchedAt: '2026-07-20T00:00:00.000Z'
    },
    score: 88,
    summary: 'Great match',
    matchReasons: ['Python'],
    missingSkills: [],
    seniorityFit: 'good',
    redFlags: [],
    rankingScore: 80,
    ...overrides
  };
}

describe('submitCvMatch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts the CV as multipart form data to /api/match', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(202, { ticketId: 'ticket-1', remaining: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    await submitCvMatch(pdfFile());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/match');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get('cv')).toBeInstanceOf(File);
  });

  it('returns an accepted result on 2xx', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(202, { ticketId: 'ticket-1', remaining: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await submitCvMatch(pdfFile());

    expect(result).toEqual({ kind: 'accepted', response: { ticketId: 'ticket-1', remaining: 1 } });
  });

  it('posts reviewed text as plain text when no criteria are set', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(202, { ticketId: 'ticket-1', remaining: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    await submitCvMatch('## EXPÉRIENCE', { targetRole: '  ' });

    expect(fetchMock).toHaveBeenCalledWith('/api/match', {
      method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: '## EXPÉRIENCE'
    });
  });

  it.each([
    [{ targetRole: ' Data Engineer ', publishedWithinHours: '48', remotePolicy: 'Full', minimumSalary: 45000 },
      { targetRole: 'Data Engineer', publishedWithinHours: '48', remotePolicy: 'Full', minimumSalary: '45000' }],
    [{ minimumSalary: 0 }, { minimumSalary: '0' }]
  ] as const)('posts reviewed text and selected criteria as multipart data (%j)', async (criteria, fields) => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(202, { ticketId: 'ticket-1', remaining: 1 }));
    vi.stubGlobal('fetch', fetchMock);

    await submitCvMatch('## TEXTE MODIFIÉ', criteria);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/match');
    expect(init.method).toBe('POST');
    expect(init.headers).toBeUndefined();
    expect(init.body).toBeInstanceOf(FormData);
    expect(Object.fromEntries((init.body as FormData).entries())).toEqual({ cvMarkdown: '## TEXTE MODIFIÉ', ...fields });
  });

  it('returns a rate-limited result on 429', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, { error: 'Too many requests today.', resetAt: '2026-07-25T00:00:00.000Z' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await submitCvMatch(pdfFile());

    expect(result).toEqual({
      kind: 'rate-limited',
      response: { error: 'Too many requests today.', resetAt: '2026-07-25T00:00:00.000Z' }
    });
  });

  it('returns an error result with the server message on another non-OK status', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(500, { error: 'scoring provider unavailable' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await submitCvMatch(pdfFile());

    expect(result).toEqual({ kind: 'error', message: 'scoring provider unavailable' });
  });

  it('recognizes a gateway interruption as unconfirmed only when the upload has a retry key', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(502, { error: 'gateway interrupted' }));
    vi.stubGlobal('fetch', fetchMock);
    const id = 'eaf24479-7335-4efa-bb78-c22e8228f85a';
    await expect(submitCvMatch(pdfFile(), {}, id)).resolves.toEqual({ kind: 'unconfirmed' });
    expect(new Headers(fetchMock.mock.lastCall?.[1].headers).get('idempotency-key')).toBe(id);
  });

  it('falls back to a generic error message when the error body cannot be parsed', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => {
        throw new Error('not json');
      }
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await submitCvMatch(pdfFile());

    expect(result).toEqual({ kind: 'error', message: 'Unable to submit your CV. Please try again.' });
  });
});

describe('fetchMatchTicket', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests the ticket by id', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { id: 'ticket-1', status: 'pending', createdAt: '2026-07-24T10:00:00.000Z' }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchMatchTicket('ticket-1');

    expect(fetchMock).toHaveBeenCalledWith('/api/match/ticket-1');
  });

  it('returns an ok result with the ticket on 200', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(200, {
        id: 'ticket-1',
        status: 'completed',
        createdAt: '2026-07-24T10:00:00.000Z',
        results: [scoredJobFixture()]
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchMatchTicket('ticket-1');

    expect(result.kind).toBe('ok');
    expect(result).toMatchObject({ ticket: { id: 'ticket-1', status: 'completed' } });
  });

  it('returns a not-found result on 404', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(404, {}));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchMatchTicket('ticket-1');

    expect(result).toEqual({ kind: 'not-found' });
  });

  it('returns an error result on another non-OK status', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(500, {}));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchMatchTicket('ticket-1');

    expect(result).toEqual({ kind: 'error' });
  });
});

describe('fetchCvPreview', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts the CV as multipart form data to /api/match/preview', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(200, { markdown: '## EXPERIENCE' }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchCvPreview(pdfFile());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/match/preview');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get('cv')).toBeInstanceOf(File);
  });

  it('returns the exact markdown on 200', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(200, {
      markdown: '## EXPERIENCE\n\nBackend Engineer', targetRole: 'Backend Engineer'
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchCvPreview(pdfFile());

    expect(result).toEqual({ kind: 'ok', markdown: '## EXPERIENCE\n\nBackend Engineer', targetRole: 'Backend Engineer' });
  });

  it('returns the server error message on a non-OK status', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(400, { error: 'Unsupported file type.' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchCvPreview(pdfFile());

    expect(result).toEqual({ kind: 'error', message: 'Unsupported file type.' });
  });

  it('recognizes a gateway interruption as unconfirmed only when the upload has a retry key', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(502, { error: 'gateway interrupted' }));
    vi.stubGlobal('fetch', fetchMock);
    const id = 'eaf24479-7335-4efa-bb78-c22e8228f85a';
    await expect(submitCvMatch(pdfFile(), {}, id)).resolves.toEqual({ kind: 'unconfirmed' });
    expect(new Headers(fetchMock.mock.lastCall?.[1].headers).get('idempotency-key')).toBe(id);
  });

  it('falls back to a generic error message when the error body cannot be parsed', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => {
        throw new Error('not json');
      }
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchCvPreview(pdfFile());

    expect(result).toEqual({ kind: 'error', message: 'Unable to preview your CV text. Please try again.' });
  });
});
