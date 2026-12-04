import { ref } from 'vue';
import type { SearchCriteria } from '../types/search-criteria.js';
import type { MatchedJob } from '../types/job.js';
import type { ApiMatchTicket } from '../types/match-api.js';
import { fetchCvPreview, fetchMatchTicket, submitCvMatch } from '../utils/match-api-client.js';
import { toMatchedJob } from '../utils/map-scored-job.js';
import { validateCvFile } from '../utils/validate-cv-file.js';

export type FlowPanel = 'upload' | 'scanning' | 'results' | 'limited' | 'error';

const POLL_INTERVAL_MS = 2000;
// Match tickets live for minutes, not hours (ADR 0016 §4) — bail out well
// before that TTL rather than polling a ticket that's already expired.
const MAX_POLL_ATTEMPTS = 90;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createMatchFlow() {
  const panel = ref<FlowPanel>('upload');
  // Optimistic default shown before the first real request — the server is
  // the only source of truth for the actual count (IP+day, in Redis) and
  // corrects this as soon as a request resolves.
  const checksLeft = ref(2);
  const selectedFile = ref<File | null>(null);
  const fileError = ref<string | null>(null);
  const isPreviewOpen = ref(false);
  const previewMarkdown = ref<string | null>(null);
  const detectedRole = ref<string | null>(null);
  const quotaKnown = ref(false);
  const isPreviewLoading = ref(false);
  const previewError = ref<string | null>(null);
  const results = ref<readonly MatchedJob[]>([]);
  const resetAt = ref<Date | null>(null);
  const errorMessage = ref<string | null>(null);

  type PreviewLoad = { readonly file: File; readonly promise: Promise<void> };
  let previewLoad: PreviewLoad | null = null;

  function clearPreview() {
    isPreviewOpen.value = false;
    previewMarkdown.value = null;
    detectedRole.value = null;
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
      previewMarkdown.value = result.markdown;
      detectedRole.value = result.targetRole ?? null;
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
    await preparePreview(file);
  }

  async function preparePreview(file: File) {
    previewError.value = null;

    // The previewed markdown is cached for the currently selected file so
    // closing/reopening is instant and never re-parses the CV.
    if (previewMarkdown.value !== null) return;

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

  async function pollTicket(ticketId: string): Promise<ApiMatchTicket> {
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

  async function runCheck(criteria?: SearchCriteria) {
    if (panel.value === 'scanning') return;
    const file = selectedFile.value;
    if (!file) return;

    const validation = validateCvFile(file);
    if (!validation.valid) {
      fileError.value = validation.error ?? 'This file cannot be uploaded.';
      return;
    }

    panel.value = 'scanning';
    errorMessage.value = null;

    try {
      const submission = await (criteria ? submitCvMatch(file, criteria) : submitCvMatch(file));

      if (submission.kind === 'rate-limited') {
        resetAt.value = new Date(submission.response.resetAt);
        checksLeft.value = 0;
        quotaKnown.value = true;
        panel.value = 'limited';
        return;
      }

      if (submission.kind === 'error') {
        throw new Error(submission.message);
      }

      checksLeft.value = submission.response.remaining;
      quotaKnown.value = true;

      const ticket = await pollTicket(submission.response.ticketId);
      if (ticket.status === 'failed') {
        throw new Error(ticket.error);
      }

      const now = new Date();
      results.value = ticket.status === 'completed' ? ticket.results.map((job) => toMatchedJob(job, now)) : [];
      panel.value = 'results';
    } catch (error) {
      errorMessage.value = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
      panel.value = 'error';
    } finally {
      selectedFile.value = null;
      clearPreview();
    }
  }

  function reset() {
    panel.value = 'upload';
    selectedFile.value = null;
    fileError.value = null;
    clearPreview();
    results.value = [];
    errorMessage.value = null;
  }

  return {
    panel,
    checksLeft,
    selectedFile,
    fileError,
    isPreviewOpen,
    previewMarkdown,
    detectedRole,
    quotaKnown,
    isPreviewLoading,
    previewError,
    results,
    resetAt,
    errorMessage,
    selectFile,
    togglePreview,
    preparePreview,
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
