import { computed, ref } from 'vue';
import type { MatchedJob } from '../types/job.js';
import type { ApiMatchTicket, ApiScoringReport } from '../types/match-api.js';
import type { SearchCriteria } from '../types/search-criteria.js';
import { fetchCvPreview, fetchMatchTicket, submitCvMatch } from '../utils/match-api-client.js';
import { toMatchedJob } from '../utils/map-scored-job.js';
import { asSourceRanges, visibleSections } from '../utils/cv-preview.js';
import type { HiddenPassage, TextRange } from '../utils/cv-preview.js';
import { validateCvFile } from '../utils/validate-cv-file.js';
import { isMatchReceiptFresh, readMatchReceipt, writeMatchReceipt } from '../utils/match-receipt.js';
import type { MatchReceipt } from '../utils/match-receipt.js';

export type FlowPanel = 'upload' | 'scanning' | 'results' | 'limited' | 'error';

const POLL_INTERVAL_MS = 2000;
const DAILY_ATTEMPTS = 2;
const SLOW_ANALYSIS_MS = 120_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createMatchFlow() {
  const panel = ref<FlowPanel>('upload');
  // Optimistic default shown before the first real request — the server is
  // the only source of truth for the actual count (IP+day, in Redis) and
  // corrects this as soon as a request resolves.
  const checksLeft = ref(DAILY_ATTEMPTS);
  const quotaKnown = ref(false);
  const selectedFile = ref<File | null>(null);
  const fileError = ref<string | null>(null);
  const isPreviewOpen = ref(false);
  const originalMarkdown = ref<string | null>(null);
  const detectionSnapshot = ref<{ markdown: string; role: string | null } | null>(null);
  const hiddenPassages = ref<readonly HiddenPassage[]>([]);
  const previewSections = computed(() => visibleSections(originalMarkdown.value ?? '', hiddenPassages.value));
  const previewMarkdown = computed(() =>
    originalMarkdown.value === null ? null : previewSections.value.map(({ text }) => text).join('')
  );
  const detectedRole = computed(() => {
    const snapshot = detectionSnapshot.value;
    const visible = previewMarkdown.value;
    if (!snapshot?.role || visible === null) return null;
    if (visible === snapshot.markdown) return snapshot.role;
    const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('fr').replace(/\s+/g, ' ').trim();
    return normalize(visible).includes(normalize(snapshot.role)) ? snapshot.role : null;
  });
  const isPreviewLoading = ref(false);
  const previewError = ref<string | null>(null);
  const results = ref<readonly MatchedJob[]>([]);
  const report = ref<ApiScoringReport>();
  const attemptReturned = ref(false);
  const resetAt = ref<Date | null>(null);
  const errorMessage = ref<string | null>(null);
  const slowAnalysis = ref(false);
  const canRetry = ref(false);
  let generation = 0;
  let retrySubmission: { requestId: string; startedAt: number; cv: File | string; criteria?: SearchCriteria } | null = null;

  let previewLoad: ReturnType<typeof fetchCvPreview> | null = null;

  function clearPreview() {
    isPreviewOpen.value = false;
    originalMarkdown.value = null;
    detectionSnapshot.value = null;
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

  async function togglePreview() {
    if (isPreviewOpen.value) {
      isPreviewOpen.value = false;
      return;
    }

    const file = selectedFile.value;
    if (!file || !validateCvFile(file).valid) return;

    isPreviewOpen.value = true;
    await preparePreview();
  }

  async function preparePreview() {
    const file = selectedFile.value;
    if (!file || fileError.value) return;
    previewError.value = null;

    // The previewed markdown is cached for the currently selected file so
    // closing/reopening is instant and never re-parses the CV.
    if (originalMarkdown.value !== null) return;

    // A close/reopen while the first parse is still in flight must join the
    // existing request instead of starting a duplicate PDF/DOCX parse.
    if (previewLoad) {
      await previewLoad;
      return;
    }

    isPreviewLoading.value = true;
    const load = fetchCvPreview(file);
    previewLoad = load;
    try {
      const result = await load;
      // A removed or replaced CV may still have an outstanding request.
      if (previewLoad !== load) return;
      if (result.kind === 'ok') {
        // Textarea selection offsets use LF even when the source uses CRLF or CR.
        originalMarkdown.value = result.markdown.replace(/\r\n?/g, '\n');
        detectionSnapshot.value = { markdown: originalMarkdown.value, role: result.targetRole ?? null };
      } else {
        previewError.value = result.message;
      }
    } finally {
      if (previewLoad === load) {
        previewLoad = null;
        isPreviewLoading.value = false;
      }
    }
  }

  function editPreviewText(markdown: string) {
    // Hidden passage offsets belong to the current draft.
    if (originalMarkdown.value === null || hiddenPassages.value.length) return;
    originalMarkdown.value = markdown.replace(/\r\n?/g, '\n');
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

  function beginTracking(): number {
    panel.value = 'scanning';
    errorMessage.value = null;
    attemptReturned.value = false;
    canRetry.value = false;
    slowAnalysis.value = false;
    return ++generation;
  }

  function showFailure(message: string) {
    errorMessage.value = message;
    panel.value = 'error';
  }

  async function pollTicket(receipt: MatchReceipt, active: number): Promise<void> {
    while (active === generation) {
      slowAnalysis.value = Date.now() - receipt.startedAt >= SLOW_ANALYSIS_MS;
      const response = await fetchMatchTicket(receipt.id).catch(() => ({ kind: 'error' as const }));
      if (active !== generation) return;
      if (response.kind === 'not-found') {
        writeMatchReceipt(null);
        showFailure('La demande a expiré ou n’a pas été reçue. Tu peux lancer une nouvelle analyse.');
        return;
      }

      if (response.kind === 'ok' && response.ticket.status !== 'pending') {
        const { ticket } = response;
        if (ticket.remaining !== undefined) {
          checksLeft.value = ticket.remaining;
          quotaKnown.value = true;
          attemptReturned.value = true;
        }
        if (ticket.status === 'failed') {
          writeMatchReceipt(null);
          showFailure(ticket.error);
        } else {
          const now = new Date();
          const evidenceByJob = ticket.skillEvidenceByJob;
          results.value = ticket.results.map((job) =>
            toMatchedJob(job, now, evidenceByJob === undefined ? undefined : evidenceByJob[job.job.id] ?? [])
          );
          report.value = ticket.report;
          panel.value = 'results';
        }
        return;
      }

      await sleep(POLL_INTERVAL_MS);
    }
  }

  async function sendMatch(draft: NonNullable<typeof retrySubmission>) {
    const active = beginTracking();
    const slowTimer = setTimeout(() => {
      if (active === generation) slowAnalysis.value = true;
    }, Math.max(0, SLOW_ANALYSIS_MS - (Date.now() - draft.startedAt)));
    try {
      const submission = await submitCvMatch(draft.cv, draft.criteria, draft.requestId)
        .catch(() => ({ kind: 'unconfirmed' as const }));
      if (active !== generation) return;

      if (submission.kind === 'unconfirmed') {
        retrySubmission = draft;
        canRetry.value = true;
        showFailure('La connexion a été interrompue. Réessaie pour reprendre la même demande.');
        return;
      }

      retrySubmission = null;
      if (submission.kind === 'rate-limited') {
        writeMatchReceipt(null);
        if (submission.response.code === 'MATCH_UPLOAD_RATE_LIMIT') {
          showFailure(submission.response.error);
        } else {
          resetAt.value = new Date(submission.response.resetAt);
          checksLeft.value = 0;
          quotaKnown.value = true;
          panel.value = 'limited';
        }
        return;
      }

      if (submission.kind === 'error') {
        writeMatchReceipt(null);
        showFailure(submission.message);
        return;
      }

      resetAt.value = null;
      if (submission.response.remaining !== undefined) {
        checksLeft.value = submission.response.remaining;
        quotaKnown.value = true;
      }

      const accepted = { id: submission.response.ticketId, startedAt: draft.startedAt };
      writeMatchReceipt(accepted);
      await pollTicket(accepted, active);
    } finally {
      clearTimeout(slowTimer);
    }
  }

  async function runCheck(criteria?: SearchCriteria) {
    if (panel.value === 'scanning' || isPreviewLoading.value) return;
    const file = selectedFile.value;
    if (!file) return;
    if (previewMarkdown.value !== null && !previewMarkdown.value.trim()) return;

    const validation = validateCvFile(file);
    if (!validation.valid) {
      fileError.value = validation.error ?? 'This file cannot be uploaded.';
      return;
    }

    const requestId = crypto.randomUUID();
    const startedAt = Date.now();
    const cv = previewMarkdown.value ?? file;
    retrySubmission = null;
    selectedFile.value = null;
    clearPreview();
    await sendMatch({ cv, requestId, startedAt, ...(criteria === undefined ? {} : { criteria }) });
  }

  async function resumeMatch(): Promise<boolean> {
    if (panel.value === 'scanning' || panel.value === 'results') return false;
    const receipt = readMatchReceipt();
    if (!receipt) return false;
    const active = beginTracking();
    await pollTicket(receipt, active);
    return true;
  }

  async function retryMatch() {
    if (!canRetry.value || !retrySubmission || panel.value === 'scanning') return;
    const draft = retrySubmission;
    if (!isMatchReceiptFresh({ id: draft.requestId, startedAt: draft.startedAt })) {
      retrySubmission = null;
      canRetry.value = false;
      showFailure('La demande a expiré. Tu peux lancer une nouvelle analyse.');
      return;
    }
    await sendMatch(draft);
  }

  function onQuotaReset() {
    if (!resetAt.value || resetAt.value.getTime() > Date.now()) return;
    resetAt.value = null;
    checksLeft.value = DAILY_ATTEMPTS;
    quotaKnown.value = false;
    if (panel.value === 'limited') panel.value = 'upload';
  }

  function reset() {
    generation += 1;
    retrySubmission = null;
    writeMatchReceipt(null);
    slowAnalysis.value = false;
    canRetry.value = false;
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
    quotaKnown,
    selectedFile,
    fileError,
    isPreviewOpen,
    previewMarkdown,
    detectedRole,
    hiddenPassages,
    isPreviewLoading,
    previewError,
    results,
    report,
    attemptReturned,
    resetAt,
    errorMessage,
    slowAnalysis,
    canRetry,
    resumeMatch,
    retryMatch,
    selectFile,
    togglePreview,
    preparePreview,
    editPreviewText,
    hidePreviewPassage,
    restorePreviewPassage,
    runCheck,
    onQuotaReset,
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
