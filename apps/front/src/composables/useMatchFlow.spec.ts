import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { createMatchFlow } from './useMatchFlow.js';
import * as matchApiClient from '../utils/match-api-client.js';
import type { FetchCvPreviewResult } from '../utils/match-api-client.js';
import type { ApiScoredJob } from '../types/match-api.js';
import { readMatchReceipt, writeMatchReceipt } from '../utils/match-receipt.js';
import { makeRankingContext } from '../utils/incremental-match.js';
import type { SavedRanking } from '../utils/saved-ranking.js';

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

const POLL_INTERVAL_MS = 2000;

describe('createMatchFlow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('starts on the upload panel with no file selected', () => {
    const flow = createMatchFlow();
    expect(flow.panel.value).toBe('upload');
    expect(flow.selectedFile.value).toBeNull();
    expect(flow.fileError.value).toBeNull();
  });

  it('does nothing when running a check without a selected file', async () => {
    const submitSpy = vi.spyOn(matchApiClient, 'submitCvMatch');
    const flow = createMatchFlow();

    await flow.runCheck();

    expect(flow.panel.value).toBe('upload');
    expect(submitSpy).not.toHaveBeenCalled();
  });

  it('flags an oversized or wrong-type file at selection time and blocks submission', async () => {
    const submitSpy = vi.spyOn(matchApiClient, 'submitCvMatch');
    const flow = createMatchFlow();

    flow.selectFile(new File(['x'], 'cv.exe', { type: 'application/x-msdownload' }));
    expect(flow.fileError.value).toBeTruthy();

    await flow.runCheck();

    expect(submitSpy).not.toHaveBeenCalled();
    expect(flow.panel.value).toBe('upload');
  });

  it('does not preview without an accepted file', async () => {
    const previewSpy = vi.spyOn(matchApiClient, 'fetchCvPreview');
    const flow = createMatchFlow();

    await flow.togglePreview();

    expect(previewSpy).not.toHaveBeenCalled();
    expect(flow.isPreviewOpen.value).toBe(false);
  });

  it('opens the preview with the exact backend text without submitting a match or consuming an attempt', async () => {
    const submitSpy = vi.spyOn(matchApiClient, 'submitCvMatch');
    const previewSpy = vi.spyOn(matchApiClient, 'fetchCvPreview').mockResolvedValueOnce({
      kind: 'ok',
      markdown: '## EXPERIENCE\n\nBackend Engineer at Acme'
    });
    const flow = createMatchFlow();
    const file = pdfFile();
    flow.selectFile(file);
    const checksBefore = flow.checksLeft.value;

    await flow.togglePreview();

    expect(previewSpy).toHaveBeenCalledWith(file, expect.any(AbortSignal));
    expect(flow.isPreviewOpen.value).toBe(true);
    expect(flow.previewMarkdown.value).toBe('## EXPERIENCE\n\nBackend Engineer at Acme');
    expect(submitSpy).not.toHaveBeenCalled();
    expect(flow.checksLeft.value).toBe(checksBefore);
    expect(flow.panel.value).toBe('upload');
  });

  it('closes and reopens from cache without another preview request', async () => {
    const previewSpy = vi.spyOn(matchApiClient, 'fetchCvPreview').mockResolvedValueOnce({
      kind: 'ok',
      markdown: '## SKILLS'
    });
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());

    await flow.togglePreview();
    await flow.togglePreview();
    expect(flow.isPreviewOpen.value).toBe(false);

    await flow.togglePreview();

    expect(flow.isPreviewOpen.value).toBe(true);
    expect(flow.previewMarkdown.value).toBe('## SKILLS');
    expect(previewSpy).toHaveBeenCalledTimes(1);
  });

  it('posts the exact visible text when the preview has been closed', async () => {
    const markdown = '  Ingénieure\r\nAdresse : Paris\r\n\nMobilité : Lyon  \r';
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ markdown }))
      .mockResolvedValueOnce(Response.json({ error: 'Stop after submission' }, { status: 400 }));
    vi.stubGlobal('fetch', fetch);
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.togglePreview();
    const address = flow.previewMarkdown.value!.indexOf('Adresse : Paris');
    flow.hidePreviewPassage({ start: address, end: address + 'Adresse : Paris'.length });
    await flow.togglePreview();
    await flow.runCheck();

    expect(fetch).toHaveBeenLastCalledWith('/api/match', {
      method: 'POST',
      headers: expect.any(Headers),
      body: '  Ingénieure\n\n\nMobilité : Lyon  \n'
    });
    const headers = new Headers(fetch.mock.lastCall?.[1].headers);
    expect(headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(headers.get('idempotency-key')).toMatch(/^[a-f0-9-]{36}$/);
  });

  it('hides only the selected occurrence and restores just that passage after reopening', async () => {
    vi.spyOn(matchApiClient, 'fetchCvPreview').mockResolvedValueOnce({
      kind: 'ok',
      markdown: 'Adresse : Rue des Lilas\nStage : Rue des Lilas'
    });
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.togglePreview();

    flow.hidePreviewPassage({ start: 10, end: 23 });
    expect(flow.previewMarkdown.value).toBe('Adresse : \nStage : Rue des Lilas');
    const secondStart = flow.previewMarkdown.value!.lastIndexOf('Rue des Lilas');
    flow.hidePreviewPassage({ start: secondStart, end: secondStart + 13 });
    await flow.togglePreview();
    await flow.togglePreview();
    expect(flow.previewMarkdown.value).toBe('Adresse : \nStage : ');

    flow.restorePreviewPassage(flow.hiddenPassages.value[0]!.id);
    expect(flow.previewMarkdown.value).toBe('Adresse : Rue des Lilas\nStage : ');
  });

  it('submits edited Markdown and drops CV state after the match resolves', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ markdown: 'Backend engineer\r\nPython' }))
      .mockResolvedValueOnce(Response.json({ error: 'Stop after submission' }, { status: 400 }));
    vi.stubGlobal('fetch', fetch);
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.preparePreview();

    flow.editPreviewText('Backend engineer\r\nPython and PostgreSQL');
    await flow.runCheck();

    expect(fetch).toHaveBeenLastCalledWith('/api/match', {
      method: 'POST',
      headers: expect.any(Headers),
      body: 'Backend engineer\nPython and PostgreSQL'
    });
    const headers = new Headers(fetch.mock.lastCall?.[1].headers);
    expect(headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(headers.get('idempotency-key')).toMatch(/^[a-f0-9-]{36}$/);
    expect(flow.selectedFile.value).toBeNull();
    expect(flow.previewMarkdown.value).toBeNull();
  });

  it('submits only the visible edited Markdown when criteria are selected', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ markdown: 'Backend engineer\nParis', targetRole: 'Backend engineer' }))
      .mockResolvedValueOnce(Response.json({ error: 'Stop after submission' }, { status: 400 }));
    vi.stubGlobal('fetch', fetch);
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.preparePreview();
    expect(flow.detectedRole.value).toBe('Backend engineer');

    const draft = 'Data Engineer\nAdresse : Paris\nPython';
    flow.editPreviewText(draft);
    flow.hidePreviewPassage({ start: draft.indexOf('Adresse'), end: draft.indexOf('Python') });
    expect(flow.detectedRole.value).toBeNull();
    await flow.runCheck({ targetRole: 'Data Engineer', remotePolicy: 'Full' });

    const [url, init] = fetch.mock.lastCall as [string, RequestInit];
    expect(url).toBe('/api/match');
    expect(Object.fromEntries((init.body as FormData).entries())).toEqual({
      cvMarkdown: 'Data Engineer\nPython', targetRole: 'Data Engineer', remotePolicy: 'Full'
    });
    expect(flow.detectedRole.value).toBeNull();
  });

  it('withdraws a detected role while its text is masked and restores it when visible again', async () => {
    const markdown = 'Backend engineer\nTypeScript and SQL';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ markdown, targetRole: 'Backend engineer' })));
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.preparePreview();

    flow.hidePreviewPassage({ start: 0, end: 'Backend engineer'.length });
    expect(flow.detectedRole.value).toBeNull();
    flow.restorePreviewPassage(flow.hiddenPassages.value[0]!.id);
    expect(flow.detectedRole.value).toBe('Backend engineer');
  });

  it('keeps hidden passages restorable while drafting and accepts edits after restoration', async () => {
    vi.spyOn(matchApiClient, 'fetchCvPreview').mockResolvedValueOnce({
      kind: 'ok', markdown: 'Backend engineer\nParis'
    });
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.preparePreview();
    flow.hidePreviewPassage({ start: 17, end: 22 });

    flow.editPreviewText('Unexpected edit');
    expect(flow.previewMarkdown.value).toBe('Backend engineer\n');
    flow.restorePreviewPassage(flow.hiddenPassages.value[0]!.id);
    expect(flow.previewMarkdown.value).toBe('Backend engineer\nParis');

    flow.editPreviewText('Backend engineer\nLyon');
    expect(flow.previewMarkdown.value).toBe('Backend engineer\nLyon');
  });

  it('clears a stale preview when a different file is selected', async () => {
    const previewSpy = vi
      .spyOn(matchApiClient, 'fetchCvPreview')
      .mockResolvedValueOnce({ kind: 'ok', markdown: 'first cv' })
      .mockResolvedValueOnce({ kind: 'ok', markdown: 'second cv' });
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.togglePreview();

    const secondFile = new File(['%PDF-1.4 second cv'], 'second.pdf', { type: 'application/pdf' });
    flow.selectFile(secondFile);

    expect(flow.isPreviewOpen.value).toBe(false);
    expect(flow.previewMarkdown.value).toBeNull();

    await flow.togglePreview();

    expect(previewSpy).toHaveBeenLastCalledWith(secondFile, expect.any(AbortSignal));
    expect(flow.previewMarkdown.value).toBe('second cv');
  });

  it('shows a preview error and retries on the next open', async () => {
    vi.spyOn(matchApiClient, 'fetchCvPreview')
      .mockResolvedValueOnce({ kind: 'error', message: 'Unable to read this CV.' })
      .mockResolvedValueOnce({ kind: 'ok', markdown: '## EXPERIENCE' });
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());

    await flow.togglePreview();

    expect(flow.isPreviewOpen.value).toBe(true);
    expect(flow.previewError.value).toBe('Unable to read this CV.');
    expect(flow.previewMarkdown.value).toBeNull();

    await flow.togglePreview();
    await flow.togglePreview();

    expect(flow.previewError.value).toBeNull();
    expect(flow.previewMarkdown.value).toBe('## EXPERIENCE');
  });

  it('does not issue a duplicate preview request when reopened while one is pending', async () => {
    let resolvePreview: (result: FetchCvPreviewResult) => void = () => {};
    const previewSpy = vi.spyOn(matchApiClient, 'fetchCvPreview').mockImplementation(
      () =>
        new Promise<FetchCvPreviewResult>((resolve) => {
          resolvePreview = resolve;
        })
    );
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());

    const firstOpen = flow.togglePreview();
    await flow.togglePreview();
    const reopened = flow.togglePreview();

    expect(previewSpy).toHaveBeenCalledTimes(1);
    expect(flow.isPreviewOpen.value).toBe(true);
    expect(flow.isPreviewLoading.value).toBe(true);

    resolvePreview({ kind: 'ok', markdown: '## EXPERIENCE' });
    await Promise.all([firstOpen, reopened]);

    expect(flow.previewMarkdown.value).toBe('## EXPERIENCE');
    expect(flow.isPreviewLoading.value).toBe(false);
    expect(previewSpy).toHaveBeenCalledTimes(1);
  });

  it('ignores a previous preview after the same file is reselected', async () => {
    let resolveOld: (result: FetchCvPreviewResult) => void = () => {};
    let resolveCurrent: (result: FetchCvPreviewResult) => void = () => {};
    vi.spyOn(matchApiClient, 'fetchCvPreview')
      .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { resolveCurrent = resolve; }));
    const flow = createMatchFlow();
    const file = pdfFile();
    flow.selectFile(file);
    const oldPreview = flow.preparePreview();
    flow.selectFile(file);
    const currentPreview = flow.preparePreview();

    resolveOld({ kind: 'ok', markdown: 'Previous selection' });
    await oldPreview;
    expect(flow.previewMarkdown.value).toBeNull();
    expect(flow.isPreviewLoading.value).toBe(true);

    resolveCurrent({ kind: 'ok', markdown: 'Current selection' });
    await currentPreview;
    expect(flow.previewMarkdown.value).toBe('Current selection');
    expect(flow.isPreviewLoading.value).toBe(false);
  });

  it('never sends the older reviewed CV if replacement wins while ranking context is pending', async () => {
    const submitSpy = vi.spyOn(matchApiClient, 'submitCvMatch');
    vi.spyOn(matchApiClient, 'fetchCvPreview')
      .mockResolvedValueOnce({ kind: 'ok', markdown: 'Version A', targetRole: 'Backend' })
      .mockResolvedValueOnce({ kind: 'ok', markdown: 'Version B', targetRole: 'Data' });
    let resolveRevision!: (revision: string) => void;
    vi.spyOn(matchApiClient, 'fetchRankingRevision').mockReturnValue(
      new Promise(resolve => { resolveRevision = resolve; }),
    );
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.preparePreview();
    const revisionA = flow.cvRevision.value;
    const pending = flow.runCheck({ targetRole: 'Backend' }, { requestedNewOnly: true, readSaved: () => null });
    expect(flow.isPreviewLoading.value).toBe(true);
    await flow.replaceFile(new File(['new'], 'new.pdf', { type: 'application/pdf' }));
    resolveRevision('a'.repeat(64));
    await pending;

    expect(submitSpy).not.toHaveBeenCalled();
    expect(flow.cvRevision.value).toBe(revisionA + 1);
    expect(flow.selectedFile.value?.name).toBe('new.pdf');
    expect(flow.previewMarkdown.value).toBe('Version B');
    expect(flow.isPreviewLoading.value).toBe(false);
  });

  it.each(["erased", "replaced"] as const)(
    "does not retransmit an unconfirmed incremental request if the snapshot was %s",
    async (change) => {
      const flow = createMatchFlow();
      const file = pdfFile();
      const markdown = "Fictif Node.js";
      const criteria = { targetRole: "Backend" };
      const revision = "a".repeat(64), deviceKey = "b".repeat(64);
      const context = (await makeRankingContext(crypto, file, markdown, criteria, revision, deviceKey))!;
      const date = new Date().toISOString();
      let saved: SavedRanking | null = {
        version: 1, savedAt: date, analysedAt: date, offers: [], deviceKey,
        contextDigest: context.contextDigest, evaluatedOfferDigests: ["c".repeat(64)],
      };
      vi.spyOn(matchApiClient, "fetchCvPreview").mockResolvedValue({ kind: "ok", markdown });
      vi.spyOn(matchApiClient, "fetchRankingRevision").mockResolvedValue(revision);
      const submit = vi.spyOn(matchApiClient, "submitCvMatch").mockResolvedValue({ kind: "unconfirmed" });
      flow.selectFile(file);
      await flow.preparePreview();
      await flow.runCheck(criteria, { requestedNewOnly: true, readSaved: () => saved });
      expect(submit).toHaveBeenCalledTimes(1);
      expect(submit.mock.calls[0]?.[3]).toEqual({
        expectedRevision: revision, evaluatedOfferDigests: ["c".repeat(64)],
      });
      expect(flow.canRetry.value).toBe(true);
      saved = change === "erased" ? null : { ...saved, evaluatedOfferDigests: ["d".repeat(64)] };

      await flow.retryMatch();

      expect(submit).toHaveBeenCalledTimes(1);
      expect(flow.canRetry.value).toBe(false);
      expect(flow.errorMessage.value).toContain("Relancez une analyse complète");
    },
  );

  it('only accepts C, keeps analysis disabled while reading, and submits the latest reviewed text', async () => {
    let finishB!: (result: FetchCvPreviewResult) => void;
    let finishC!: (result: FetchCvPreviewResult) => void;
    const cText = 'Texte C, Python';
    const preview = vi.spyOn(matchApiClient, 'fetchCvPreview')
      .mockResolvedValueOnce({ kind: 'ok', markdown: 'Texte A, adresse secrète', targetRole: 'Texte A' })
      .mockImplementationOnce(() => new Promise(resolve => { finishB = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishC = resolve; }));
    const submit = vi.spyOn(matchApiClient, 'submitCvMatch').mockResolvedValueOnce({
      kind: 'error', message: 'Stop after inspection'
    });
    const flow = createMatchFlow();
    const a = pdfFile();
    const b = new File(['B'], 'B.pdf', { type: 'application/pdf' });
    const c = new File(['C'], 'C.pdf', { type: 'application/pdf' });
    flow.selectFile(a);
    await flow.preparePreview();
    flow.hidePreviewPassage({ start: 9, end: 24 });

    const revision = flow.cvRevision.value;
    const bReading = flow.replaceFile(b);
    const cReading = flow.replaceFile(c);
    expect(preview.mock.calls[1]?.[1]?.aborted).toBe(true);
    expect(flow.selectedFile.value).toBe(a);
    expect(flow.isPreviewLoading.value).toBe(true);
    await flow.runCheck();
    expect(submit).not.toHaveBeenCalled();

    finishC({ kind: 'ok', markdown: cText, targetRole: 'Texte C' });
    await cReading;
    finishB({ kind: 'error', message: 'Erreur PDF B' });
    await bReading;
    expect(flow.selectedFile.value).toBe(c);
    expect(flow.cvRevision.value).toBe(revision + 1);
    expect(flow.previewMarkdown.value).toBe(cText);
    expect(flow.detectedRole.value).toBe('Texte C');
    expect(flow.hiddenPassages.value).toEqual([]);
    expect(flow.reviewReplacement.value).toBe(true);
    expect(flow.replacementError.value).toBeNull();
    expect(flow.isPreviewLoading.value).toBe(false);

    await flow.runCheck({ remotePolicy: 'Hybrid' });
    expect(submit).toHaveBeenCalledExactlyOnceWith(cText, { remotePolicy: 'Hybrid' }, expect.any(String));
  });

  it.each([
    { file: () => new File(['x'], 'C.txt', { type: 'text/plain' }), error: 'Choisissez un fichier PDF ou DOCX.' },
    { file: () => new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'C.pdf', { type: 'application/pdf' }), error: 'Le fichier dépasse la limite de 5 Mo.' },
    { file: () => new File(['x'], 'C.pdf', { type: 'application/pdf' }), error: 'Ce CV ne contient pas de texte lisible.' },
  ])('retains A and its reviewed text/marks when C fails with $error', async ({ file, error }) => {
    const preview = vi.spyOn(matchApiClient, 'fetchCvPreview')
      .mockResolvedValueOnce({ kind: 'ok', markdown: 'Texte A, adresse secrète' })
      .mockResolvedValueOnce({ kind: 'ok', markdown: ' \n ' });
    const flow = createMatchFlow();
    const a = pdfFile();
    flow.selectFile(a);
    await flow.preparePreview();
    flow.hidePreviewPassage({ start: 9, end: 24 });
    const masked = flow.previewMarkdown.value;
    const hidden = flow.hiddenPassages.value;
    const revision = flow.cvRevision.value;

    await flow.replaceFile(file());
    expect(flow.selectedFile.value).toBe(a);
    expect(flow.cvRevision.value).toBe(revision);
    expect(flow.previewMarkdown.value).toBe(masked);
    expect(flow.hiddenPassages.value).toEqual(hidden);
    expect(flow.replacementError.value).toBe(error);
    expect(flow.isPreviewLoading.value).toBe(false);
    expect(preview.mock.calls.length).toBe(error.includes('lisible') ? 2 : 1);
    const submit = vi.spyOn(matchApiClient, 'submitCvMatch').mockResolvedValue({
      kind: 'error', message: 'Stop after inspection'
    });
    await flow.runCheck();
    expect(submit).toHaveBeenCalledExactlyOnceWith(masked, undefined, expect.any(String));
  });

  it('aborts a pending replacement on removal and ignores its eventual result', async () => {
    let finished!: (result: FetchCvPreviewResult) => void;
    const preview = vi.spyOn(matchApiClient, 'fetchCvPreview')
      .mockResolvedValueOnce({ kind: 'ok', markdown: 'Texte A, adresse secrète', targetRole: 'Texte A' })
      .mockImplementationOnce(() => new Promise(resolve => { finished = resolve; }));
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.preparePreview();
    flow.hidePreviewPassage({ start: 9, end: 24 });
    const replacement = flow.replaceFile(new File(['B'], 'B.pdf', { type: 'application/pdf' }));

    flow.reset();
    expect(preview.mock.calls[1]?.[1]?.aborted).toBe(true);
    finished({ kind: 'ok', markdown: 'Late B', targetRole: 'Late B' });
    await replacement;
    expect(flow.selectedFile.value).toBeNull();
    expect(flow.previewMarkdown.value).toBeNull();
    expect(flow.detectedRole.value).toBeNull();
    expect(flow.hiddenPassages.value).toEqual([]);
    expect(flow.isPreviewLoading.value).toBe(false);
    expect(flow.replacementError.value).toBeNull();
  });

  it('polls the ticket until it completes, then renders ranked results and updates the remaining count', async () => {
    vi.spyOn(matchApiClient, 'submitCvMatch').mockResolvedValueOnce({
      kind: 'accepted',
      response: { ticketId: 'ticket-1', remaining: 1 }
    });
    vi.spyOn(matchApiClient, 'fetchMatchTicket')
      .mockResolvedValueOnce({
        kind: 'ok',
        ticket: { id: 'ticket-1', status: 'pending', createdAt: '2026-07-24T10:00:00.000Z' }
      })
      .mockResolvedValueOnce({
        kind: 'ok',
        ticket: {
          id: 'ticket-1',
          status: 'completed',
          createdAt: '2026-07-24T10:00:00.000Z',
          results: [scoredJobFixture()]
        }
      });

    const flow = createMatchFlow();
    flow.selectFile(pdfFile());

    const run = flow.runCheck();
    expect(flow.panel.value).toBe('scanning');

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await run;

    expect(flow.panel.value).toBe('results');
    expect(flow.checksLeft.value).toBe(1);
    expect(flow.results.value).toHaveLength(1);
    expect(flow.results.value[0]).toMatchObject({ id: 'job-1', score: 88, title: 'Backend Engineer' });
    expect(matchApiClient.fetchMatchTicket).toHaveBeenCalledWith('ticket-1');
  });

  it('routes to the limited panel with the reset time once the daily quota is exhausted', async () => {
    vi.spyOn(matchApiClient, 'submitCvMatch').mockResolvedValueOnce({
      kind: 'rate-limited',
      response: { error: 'Too many requests today.', resetAt: '2026-07-25T00:00:00.000Z' }
    });

    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.runCheck();

    expect(flow.panel.value).toBe('limited');
    expect(flow.checksLeft.value).toBe(0);
    expect(flow.resetAt.value).toEqual(new Date('2026-07-25T00:00:00.000Z'));
  });

  it('keeps the daily balance when an upload is briefly throttled', async () => {
    const response = {
      error: 'Too many CV uploads. Please try again shortly.',
      resetAt: '2026-07-24T10:01:00.000Z',
      code: 'MATCH_UPLOAD_RATE_LIMIT' as const
    };
    vi.spyOn(matchApiClient, 'submitCvMatch').mockResolvedValueOnce({ kind: 'rate-limited', response });

    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.runCheck();

    expect(flow.panel.value).toBe('error');
    expect(flow.errorMessage.value).toBe(response.error);
    expect(flow.checksLeft.value).toBe(2);
    expect(flow.resetAt.value).toBeNull();
  });

  it('clears the limited screen at its server-provided quota reset time', async () => {
    vi.setSystemTime(new Date('2026-07-24T23:59:00Z'));
    vi.spyOn(matchApiClient, 'submitCvMatch').mockResolvedValueOnce({
      kind: 'rate-limited',
      response: { error: 'Too many requests today.', resetAt: '2026-07-25T00:00:00Z' }
    });
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.runCheck();

    flow.onQuotaReset();
    expect(flow.panel.value).toBe('limited');
    expect(flow.quotaKnown.value).toBe(true);

    vi.advanceTimersByTime(60_000);
    flow.onQuotaReset();
    expect(flow.panel.value).toBe('upload');
    expect(flow.quotaKnown.value).toBe(false);
    expect(flow.resetAt.value).toBeNull();
  });

  it('shows an error state when the ticket ultimately fails', async () => {
    vi.spyOn(matchApiClient, 'submitCvMatch').mockResolvedValueOnce({
      kind: 'accepted',
      response: { ticketId: 'ticket-1', remaining: 1 }
    });
    vi.spyOn(matchApiClient, 'fetchMatchTicket').mockResolvedValueOnce({
      kind: 'ok',
      ticket: {
        id: 'ticket-1',
        status: 'failed',
        createdAt: '2026-07-24T10:00:00.000Z',
        error: 'scoring provider unavailable'
      }
    });

    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.runCheck();

    expect(flow.panel.value).toBe('error');
    expect(flow.errorMessage.value).toBe('scoring provider unavailable');
  });

  it('retries an unconfirmed POST with the same identifier and suppresses a double click', async () => {
    const submit = vi.spyOn(matchApiClient, 'submitCvMatch')
      .mockResolvedValueOnce({ kind: 'unconfirmed' })
      .mockImplementationOnce(async (_cv, _criteria, requestId) => ({
        kind: 'accepted', response: { ticketId: requestId!, remaining: 1 }
      }));
    vi.spyOn(matchApiClient, 'fetchMatchTicket').mockImplementationOnce(async (ticketId) => ({
        kind: 'ok', ticket: { id: ticketId, status: 'completed', createdAt: new Date().toISOString(), results: [scoredJobFixture()] }
      }));
    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await Promise.all([flow.runCheck(), flow.runCheck()]);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(flow.canRetry.value).toBe(true);
    await flow.retryMatch();
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[0]?.[2]).toBe(submit.mock.calls[1]?.[2]);
    expect(flow.panel.value).toBe('results');
    expect(flow.selectedFile.value).toBeNull();
  });

  it('resumes the opaque receipt after reload and continues after the two-minute warning and network error', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('window', { sessionStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key)
    } });
    const id = 'eaf24479-7335-4efa-bb78-c22e8228f85a';
    const startedAt = Date.now() - 119_999;
    writeMatchReceipt({ id, startedAt });
    expect([...data.values()]).toEqual([JSON.stringify({ id, startedAt })]);
    const submit = vi.spyOn(matchApiClient, 'submitCvMatch');
    vi.spyOn(matchApiClient, 'fetchMatchTicket')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ kind: 'ok', ticket: { id, status: 'pending', createdAt: new Date().toISOString() } })
      .mockResolvedValueOnce({ kind: 'ok', ticket: {
        id, status: 'completed', createdAt: new Date().toISOString(),
        results: [scoredJobFixture({ job: { ...scoredJobFixture().job, salaryLabel: '40–47 k€' } })],
        report: { eligible: 1, sent: 1, evaluated: 1, appliedMinimumSalary: 45000 },
        skillEvidenceByJob: { 'job-1': [{ skill: 'Python', level: 'Confirmé', excerpt: 'Projet fictif en Python' }] }
      } });
    const flow = createMatchFlow();
    const run = flow.resumeMatch();
    expect(flow.panel.value).toBe('scanning');
    expect(flow.slowAnalysis.value).toBe(false);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    expect(flow.panel.value).toBe('scanning');
    expect(flow.slowAnalysis.value).toBe(true);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    await run;
    expect(flow.panel.value).toBe('results');
    expect(submit).not.toHaveBeenCalled();
    expect(flow.results.value[0]).toMatchObject({
      salaryLabel: '40–47 k€',
      appliedMinimumSalary: 45000,
      skillEvidence: [{ skill: 'Python', excerpt: 'Projet fictif en Python' }]
    });
    expect(flow.report.value?.appliedMinimumSalary).toBe(45000);
    expect(readMatchReceipt()).toEqual({ id, startedAt });
    expect([...data.values()]).toEqual([JSON.stringify({ id, startedAt })]);
  });

  it('does not resubmit when the server confirms the resumed ticket has expired', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('window', { sessionStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key)
    } });
    writeMatchReceipt({ id: 'eaf24479-7335-4efa-bb78-c22e8228f85a', startedAt: Date.now() });
    const submit = vi.spyOn(matchApiClient, 'submitCvMatch');
    vi.spyOn(matchApiClient, 'fetchMatchTicket').mockResolvedValueOnce({ kind: 'not-found' });
    const flow = createMatchFlow();
    await flow.resumeMatch();
    expect(flow.panel.value).toBe('error');
    expect(flow.canRetry.value).toBe(false);
    expect(readMatchReceipt()).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });

  it('reset returns to the initial upload state', async () => {
    vi.spyOn(matchApiClient, 'submitCvMatch').mockResolvedValueOnce({
      kind: 'accepted',
      response: { ticketId: 'ticket-1', remaining: 1 }
    });
    vi.spyOn(matchApiClient, 'fetchMatchTicket').mockResolvedValueOnce({
      kind: 'ok',
      ticket: {
        id: 'ticket-1',
        status: 'completed',
        createdAt: '2026-07-24T10:00:00.000Z',
        results: [scoredJobFixture()]
      }
    });

    const flow = createMatchFlow();
    flow.selectFile(pdfFile());
    await flow.runCheck();

    flow.reset();

    expect(flow.panel.value).toBe('upload');
    expect(flow.selectedFile.value).toBeNull();
    expect(flow.results.value).toEqual([]);
  });
});
