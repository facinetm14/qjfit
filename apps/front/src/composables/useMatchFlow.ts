import { computed, ref } from 'vue';
import { POOL_STATS } from '../data/jobs.fixture.js';
import type { MatchedJob, PoolStats } from '../types/job.js';
import type { ApiMatchTicket, ApiScoringReport } from '../types/match-api.js';
import { fetchCvPreview, fetchMatchTicket, submitCvMatch } from '../utils/match-api-client.js';
import { toMatchedJob } from '../utils/map-scored-job.js';
import { asSourceRanges, visibleSections } from '../utils/cv-preview.js';
import type { HiddenPassage, TextRange } from '../utils/cv-preview.js';
import { validateCvFile } from '../utils/validate-cv-file.js';

export type FlowPanel = 'upload' | 'scanning' | 'results' | 'limited' | 'error';

const POLL_INTERVAL_MS = 2000;
// Match tickets live for minutes, not hours (ADR 0016 §4) — bail out well
// before that TTL rather than polling a ticket that's already expired.
const MAX_POLL_ATTEMPTS = 90;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createMatchFlow(poolStats: PoolStats = POOL_STATS) {
  const panel = ref<FlowPanel>('upload');
  // Optimistic default shown before the first real request — the server is
  // the only source of truth for the actual count (IP+day, in Redis) and
  // corrects this as soon as a request resolves.
  const checksLeft = ref(2);
  const selectedFile = ref<File | null>(null);
  const fileError = ref<string | null>(null);
  const isPreviewOpen = ref(false);
  const originalMarkdown = ref<string | null>(null);
  const hiddenPassages = ref<readonly HiddenPassage[]>([]);
  const previewSections = computed(() => visibleSections(originalMarkdown.value ?? '', hiddenPassages.value));
  const previewMarkdown = computed(() =>
    originalMarkdown.value === null ? null : previewSections.value.map(({ text }) => text).join('')
  );
  const isPreviewLoading = ref(false);
  const previewError = ref<string | null>(null);
  const results = ref<readonly MatchedJob[]>([]);
  const report = ref<ApiScoringReport>();
  const attemptReturned = ref(false);
  const resetAt = ref<Date | null>(null);
  const errorMessage = ref<string | null>(null);

  type PreviewLoad = { readonly file: File; readonly promise: Promise<void> };
  let previewLoad: PreviewLoad | null = null;

  function clearPreview() {
    isPreviewOpen.value = false;
    originalMarkdown.value = null;
    hiddenPassages.value = [];
    isPreviewLoading.value = false;
    previewError.value = null;
    previewLoad = null;
  }

  function selectFile(file: File | null) {
    selectedFile.value = file;
    fileError.value = file ? validateCvFile(file).error ?? null : null;
    clearPreview();
  }

  async function loadPreview(file: File): Promise<void> {
    const result = await fetchCvPreview(file);
    // Ignore a response that arrived after the visitor picked another file.
    if (selectedFile.value !== file) return;
    if (result.kind === 'ok') {
      // Textarea selection offsets use LF even when the source uses CRLF or CR.
      originalMarkdown.value = result.markdown.replace(/\r\n?/g, '\n');
    } else {
      previewError.value = result.message;
    }
  }

  async function togglePreview() {
    if (isPreviewOpen.value) {
      isPreviewOpen.value = false;
      return;
    }

    const file = selectedFile.value;
    if (!file || !validateCvFile(file).valid) return;

    isPreviewOpen.value = true;
    previewError.value = null;

    // The previewed markdown is cached for the currently selected file so
    // closing/reopening is instant and never re-parses the CV.
    if (originalMarkdown.value !== null) return;

    // A close/reopen while the first parse is still in flight must join the
    // existing request instead of starting a duplicate PDF/DOCX parse.
    if (previewLoad) {
      await previewLoad.promise;
      return;
    }

    isPreviewLoading.value = true;
    const load: PreviewLoad = { file, promise: loadPreview(file) };
    previewLoad = load;
    try {
      await load.promise;
    } finally {
      if (previewLoad === load) {
        previewLoad = null;
      }
      if (selectedFile.value === file) {
        isPreviewLoading.value = false;
      }
    }
  }

  function hidePreviewPassage(selection: TextRange) {
    const markdown = previewMarkdown.value;
    if (markdown === null || selection.start < 0 || selection.end > markdown.length) return;
    const ranges = asSourceRanges(previewSections.value, selection);
    const first = ranges[0];
    if (!first) return;
    const text = markdown.slice(selection.start, selection.end);
    hiddenPassages.value = [...hiddenPassages.value, { id: first.start, text, ranges }];
  }

  function restorePreviewPassage(id: number) {
    hiddenPassages.value = hiddenPassages.value.filter((passage) => passage.id !== id);
  }

  async function pollTicket(ticketId: string): Promise<Exclude<ApiMatchTicket, { status: 'pending' }>> {
    for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
      const result = await fetchMatchTicket(ticketId);
      if (result.kind === 'not-found') {
        throw new Error('This match request has expired. Please try again.');
      }
      if (result.kind === 'error') {
        throw new Error('Unable to check your match status. Please try again.');
      }

      if (result.ticket.status !== 'pending') {
        return result.ticket;
      }

      await sleep(POLL_INTERVAL_MS);
    }

    throw new Error('This is taking longer than expected. Please try again.');
  }

  async function runCheck() {
    const file = selectedFile.value;
    if (!file) return;

    const validation = validateCvFile(file);
    if (!validation.valid) {
      fileError.value = validation.error ?? 'This file cannot be uploaded.';
      return;
    }

    panel.value = 'scanning';
    errorMessage.value = null;
    attemptReturned.value = false;

    try {
      const submission = await submitCvMatch(previewMarkdown.value ?? file);

      if (submission.kind === 'rate-limited') {
        if (submission.response.code === 'MATCH_UPLOAD_RATE_LIMIT') {
          throw new Error(submission.response.error);
        }
        resetAt.value = new Date(submission.response.resetAt);
        checksLeft.value = 0;
        panel.value = 'limited';
        return;
      }

      if (submission.kind === 'error') {
        throw new Error(submission.message);
      }

      checksLeft.value = submission.response.remaining;

      const ticket = await pollTicket(submission.response.ticketId);
      if (ticket.remaining !== undefined) {
        checksLeft.value = ticket.remaining;
        attemptReturned.value = true;
      }
      if (ticket.status === 'failed') {
        throw new Error(ticket.error);
      }

      const now = new Date();
      const evidenceByJob = ticket.skillEvidenceByJob;
      results.value = ticket.results.map((job) =>
        toMatchedJob(job, now, evidenceByJob === undefined ? undefined : evidenceByJob[job.job.id] ?? [])
      );
      report.value = ticket.report;
      panel.value = 'results';
    } catch (error) {
      errorMessage.value = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
      panel.value = 'error';
    }
  }

  function reset() {
    panel.value = 'upload';
    selectedFile.value = null;
    fileError.value = null;
    clearPreview();
    results.value = [];
    report.value = undefined;
    attemptReturned.value = false;
    errorMessage.value = null;
  }

  return {
    panel,
    checksLeft,
    selectedFile,
    fileError,
    isPreviewOpen,
    previewMarkdown,
    hiddenPassages,
    isPreviewLoading,
    previewError,
    results,
    report,
    attemptReturned,
    resetAt,
    errorMessage,
    poolStats,
    selectFile,
    togglePreview,
    hidePreviewPassage,
    restorePreviewPassage,
    runCheck,
    reset
  };
}

let singleton: ReturnType<typeof createMatchFlow> | null = null;

export function useMatchFlow() {
  if (!singleton) {
    singleton = createMatchFlow();
  }
  return singleton;
}
