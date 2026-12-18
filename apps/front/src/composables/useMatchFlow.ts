import { computed, ref } from 'vue';
import type { MatchedJob } from '../types/job.js';
import type { ApiMatchTicket, ApiScoringReport } from '../types/match-api.js';
import type { SearchCriteria } from '../types/search-criteria.js';
import { fetchCvPreview, fetchMatchTicket, fetchRankingRevision, submitCvMatch } from '../utils/match-api-client.js';
import { toMatchedJobs } from '../utils/map-scored-job.js';
import { asSourceRanges, visibleSections } from '../utils/cv-preview.js';
import type { HiddenPassage, TextRange } from '../utils/cv-preview.js';
import { CV_MAX_FILE_SIZE_BYTES, validateCvFile } from '../utils/validate-cv-file.js';
import { createCvSelection } from '../utils/cv-selection.js';
import { isMatchReceiptFresh, readMatchReceipt, writeMatchReceipt } from '../utils/match-receipt.js';
import type { MatchReceipt } from '../utils/match-receipt.js';

import { confirmRankingContext, incrementalSubmission, makeRankingContext } from '../utils/incremental-match.js';
import type { IncrementalSubmission, RankingContext } from '../utils/incremental-match.js';
import { rankingSnapshotIdentity, type SavedRanking } from '../utils/saved-ranking.js';

interface RankingOptions {
  readonly requestedNewOnly: boolean;
  readonly readSaved: () => SavedRanking | null;
}

interface AnalysisRankingContext {
  readonly context: RankingContext;
  readonly reusedDeviceKey: boolean;
  readonly sourceSnapshot: string | null;
}

interface MatchDraft {
  readonly cv: File | string;
  readonly criteria?: SearchCriteria;
  readonly requestId: string;
  readonly startedAt: number;
  readonly incremental?: IncrementalSubmission;
  readonly readSaved?: () => SavedRanking | null;
  readonly ranking?: AnalysisRankingContext;
  readonly requestedNewOnly?: boolean;
}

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
  const cvRevision = ref(0);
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
  const isPreparingPreview = ref(false);
  const isReplacingCv = ref(false);
  const isPreparingSubmission = ref(false);
  const isPreviewLoading = computed(() => isPreparingPreview.value || isReplacingCv.value || isPreparingSubmission.value);
  const replacementError = ref<string | null>(null);
  const reviewReplacement = ref(false);
  const previewError = ref<string | null>(null);
  const results = ref<readonly MatchedJob[]>([]);
  const analysedAt = ref<string | null>(null);
  const report = ref<ApiScoringReport>();
  const rankingContext = ref<AnalysisRankingContext>();
  const incrementalFallback = ref(false);
  let submissionPreparation = 0;
  const attemptReturned = ref(false);
  const resetAt = ref<Date | null>(null);
  const errorMessage = ref<string | null>(null);
  const slowAnalysis = ref(false);
  const canRetry = ref(false);
  let generation = 0;
  let retrySubmission: MatchDraft | null = null;

  let previewLoad: ReturnType<typeof fetchCvPreview> | null = null;
  let previewController: AbortController | null = null;
  let replacementController: AbortController | null = null;

  const cvSelection = createCvSelection<File | null, { markdown: string; role: string | null }>({
    validate: (file) => {
      if (!file) return 'Choisissez un seul CV à la fois.';
      if (validateCvFile(file).valid) return null;
      return file.size > CV_MAX_FILE_SIZE_BYTES
        ? 'Le fichier dépasse la limite de 5 Mo.'
        : 'Choisissez un fichier PDF ou DOCX.';
    },
    read: async (file) => {
      if (!file) return { kind: 'error', message: 'Aucun fichier sélectionné.' };
      const controller = new AbortController();
      replacementController = controller;
      try {
        const result = await fetchCvPreview(file, controller.signal);
        if (result.kind === 'error') return result;
        const markdown = result.markdown.replace(/\r\n?/g, '\n');
        if (!markdown.trim()) {
          return { kind: 'error', message: 'Ce CV ne contient pas de texte lisible.' };
        }
        return { kind: 'ok', preview: { markdown, role: result.targetRole ?? null } };
      } finally {
        if (replacementController === controller) replacementController = null;
      }
    },
    onPending: (active) => { isReplacingCv.value = active; },
    onError: (message) => { replacementError.value = message; },
    onAccept: (file, preview) => {
      if (!file) return;
      reviewReplacement.value = hiddenPassages.value.length > 0;
      clearPreview();
      selectedFile.value = file;
      cvRevision.value += 1;
      originalMarkdown.value = preview.markdown;
      detectionSnapshot.value = preview;
      isPreviewOpen.value = true;
    }
  });

  function cancelReplacement() {
    cvSelection.cancel();
    replacementController?.abort();
    replacementController = null;
    reviewReplacement.value = false;
  }

  function replaceFile(file: File | null) {
    if (panel.value !== 'upload') return;
    replacementController?.abort();
    replacementController = null;
    return cvSelection.select(file);
  }

  function clearPreview() {
    isPreviewOpen.value = false;
    originalMarkdown.value = null;
    detectionSnapshot.value = null;
    hiddenPassages.value = [];
    isPreparingPreview.value = false;
    previewError.value = null;
    previewLoad = null;
    previewController?.abort();
    previewController = null;
  }

  function selectFile(file: File | null) {
    cancelReplacement();
    selectedFile.value = file;
    fileError.value = file ? validateCvFile(file).error ?? null : null;
    if (file && !fileError.value) cvRevision.value += 1;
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
    if (!file || fileError.value || isReplacingCv.value) return;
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

    isPreparingPreview.value = true;
    const controller = new AbortController();
    previewController = controller;
    const load = fetchCvPreview(file, controller.signal);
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
        previewController = null;
        isPreparingPreview.value = false;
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

  async function pollTicket(receipt: MatchReceipt, active: number, draft?: MatchDraft): Promise<void> {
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
          const initial = draft?.ranking;
          const confirmed = initial && globalThis.crypto?.subtle
            ? await confirmRankingContext(crypto.subtle, initial.context, ticket.report?.rankingRevision) : undefined;
          if (active !== generation) return;
          const now = new Date();
          results.value = toMatchedJobs(ticket, now);
          analysedAt.value = ticket.createdAt;
          report.value = ticket.report;
          rankingContext.value = initial && confirmed ? { ...initial, context: confirmed } : undefined;
          incrementalFallback.value = draft?.requestedNewOnly === true && ticket.report?.analysisMode !== 'new-only';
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
      const submission = await (draft.incremental
        ? submitCvMatch(draft.cv, draft.criteria, draft.requestId, draft.incremental)
        : submitCvMatch(draft.cv, draft.criteria, draft.requestId))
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
      await pollTicket(accepted, active, draft);
    } finally {
      clearTimeout(slowTimer);
    }
  }

  async function runCheck(criteria?: SearchCriteria, rankingOptions?: RankingOptions) {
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
    let ranking: AnalysisRankingContext | undefined;
    let incremental: IncrementalSubmission | undefined;
    const preparing = ++submissionPreparation;
    if (globalThis.crypto?.subtle && rankingOptions && criteria?.targetRole && typeof cv === 'string') {
      isPreparingSubmission.value = true;
      const submittedRevision = cvRevision.value;
      const saved = rankingOptions.readSaved();
      try {
        const revision = await fetchRankingRevision();
        const context = await makeRankingContext(crypto, file, cv, criteria, revision, saved?.deviceKey);
        // Keep A/B/C selection atomic: never submit an obsolete preview after awaiting hashing.
        if (preparing !== submissionPreparation || cvRevision.value !== submittedRevision ||
            selectedFile.value !== file || previewMarkdown.value !== cv || isReplacingCv.value) return;
        const currentSaved = rankingOptions.readSaved();
        if (context && (!saved?.deviceKey || saved.deviceKey === currentSaved?.deviceKey)) {
          incremental = incrementalSubmission(rankingOptions.requestedNewOnly, currentSaved, context);
          ranking = {
            context, reusedDeviceKey: Boolean(saved?.deviceKey),
            sourceSnapshot: incremental ? rankingSnapshotIdentity(currentSaved) : null,
          };
        }
      } finally {
        if (preparing === submissionPreparation) isPreparingSubmission.value = false;
      }
    }
    selectFile(null);
    await sendMatch({
      cv, requestId, startedAt, ...(criteria === undefined ? {} : { criteria }),
      ...(ranking ? { ranking } : {}),
      ...(incremental && rankingOptions ? { incremental, readSaved: rankingOptions.readSaved } : {}),
      ...(rankingOptions?.requestedNewOnly ? { requestedNewOnly: true } : {}),
    });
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
    if (draft.incremental &&
        (!draft.ranking?.sourceSnapshot ||
          rankingSnapshotIdentity(draft.readSaved?.() ?? null) !== draft.ranking.sourceSnapshot)) {
      // This id may have been accepted: do not rewrite its idempotent payload or
      // automatically start a new one. Polling a known accepted ticket is separate.
      retrySubmission = null;
      canRetry.value = false;
      showFailure('Le suivi sauvegardé a changé ou a été effacé. Relancez une analyse complète. Aucune nouvelle demande n’a été envoyée.');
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
    submissionPreparation += 1;
    isPreparingSubmission.value = false;
    retrySubmission = null;
    writeMatchReceipt(null);
    slowAnalysis.value = false;
    canRetry.value = false;
    panel.value = 'upload';
    selectFile(null);
    results.value = [];
    analysedAt.value = null;
    report.value = undefined;
    rankingContext.value = undefined;
    incrementalFallback.value = false;
    attemptReturned.value = false;
    errorMessage.value = null;
  }

  return {
    panel,
    checksLeft,
    quotaKnown,
    selectedFile,
    cvRevision,
    fileError,
    isPreviewOpen,
    previewMarkdown,
    detectedRole,
    hiddenPassages,
    isPreviewLoading,
    isReplacingCv,
    previewError,
    replacementError,
    reviewReplacement,
    replaceFile,
    results,
    analysedAt,
    report,
    rankingContext,
    incrementalFallback,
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
