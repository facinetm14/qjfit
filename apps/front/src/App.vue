<template>
  <a class="skip" href="#main" @click.prevent="main?.focus()">Aller au contenu</a>
  <AppHeader :page="page" :analysis-link="analysisLink" />
  <main id="main" ref="main" tabindex="-1">
    <UploadPanel
      v-if="page === 'accueil'"
      :scanning="panel === 'scanning'"
      :quota="quota"
      :file-error="uploadError"
      :availability-message="availabilityMessage"
      :availability-blocked="!canUpload"
      :availability-checking="availabilityChecking"
      @refresh-availability="refreshAvailability"
      @files="selectFiles"
    />

    <aside v-if="page === 'accueil' && savedRanking" class="inside">
      <a class="secondary" href="#classement-sauvegarde">Retrouver mon classement sauvegardé</a>
    </aside>
    <SavedRankingPanel
      v-if="page === 'saved-ranking'"
      :ranking="savedRanking"
      :message="savedRankingMessage"
      @forget="removeSavedRanking"
    />

    <PreparationPanel
      v-if="page === 'analysis' && selectedFile && panel === 'upload'"
      :filename="selectedFile.name"
      :cv-revision="cvRevision"
      :loading="isPreviewLoading"
      :replacing="isReplacingCv"
      :replacement-error="replacementError"
      :review-replacement="reviewReplacement"
      :markdown="previewMarkdown"
      :detected-role="detectedRole"
      :hidden-passages="hiddenPassages"
      :error="previewError"
      v-model:criteria="criteria"
      @remove="removeFile"
      @replace="replaceFile"
      @retry="preparePreview"
      @submit="submit"
      @edit="editPreviewText"
      @hide="hidePreviewPassage"
      @restore="restorePreviewPassage"
    >
      <template #analysis-mode>
        <label v-if="canChooseNewOnly && previewMarkdown !== null" class="hint">
          <input type="checkbox" name="newOnly" :checked="requestedNewOnly" :disabled="isPreviewLoading"
            @change="changeAnalysisMode">
          Analyser seulement les nouvelles offres
          <small>Même CV, texte et critères de notation. La date de publication reste indépendante.</small>
        </label>
      </template>
    </PreparationPanel>

    <ScanningPanel v-if="page === 'analysis' && panel === 'scanning'" :slow="slowAnalysis" />
    <ResultsPanel
      v-if="panel === 'results'"
      v-show="page === 'analysis'"
      :jobs="results"
      :check-availability="page === 'analysis'"
      :report="report"
      :attempt-returned="attemptReturned"
      :quota="quota"
      :example="false"
    />
    <p v-if="page === 'analysis' && panel === 'results' && incrementalFallback" class="inside hint" role="status">
      Analyse complète : le contexte ne correspond plus au classement sauvegardé.
    </p>
    <p v-else-if="page === 'analysis' && panel === 'results' && report?.analysisMode === 'new-only'" class="inside hint" role="status">
      Offres déjà notées et inchangées : {{ report.alreadyEvaluated ?? 0 }}.
    </p>
    <aside v-if="page === 'analysis' && panel === 'results' && results.length && analysedAt" class="inside">
      <button class="secondary" type="button" @click="saveCurrentRanking">Garder cette analyse sur cet appareil</button>
      <p class="hint">Enregistre les offres et leurs notes pendant 30 jours, sans votre CV ni les justifications.</p>
      <p v-if="savedRankingMessage" role="status">{{ savedRankingMessage }}</p>
    </aside>
    <LimitedPanel
      v-if="page === 'analysis' && panel === 'limited' && resetAt"
      :reset-at="resetAt"
      :countdown="countdown"
    />
    <ErrorPanel
      v-if="page === 'analysis' && panel === 'error'"
      :message="errorMessage ?? 'Réessayez dans quelques instants.'"
      :can-retry="canRetry"
      @retry="retryMatch"
      :attempt-returned="attemptReturned"
      :quota="quota"
    />
    <ResultsPanel v-if="exampleVisited" v-show="page === 'exemple'" :jobs="EXAMPLE_RANKING" example />
  </main>
  <AppFooter :example="page === 'exemple'" />
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import AppHeader from './components/AppHeader.vue';
import AppFooter from './components/AppFooter.vue';
import UploadPanel from './components/UploadPanel.vue';
import PreparationPanel from './components/PreparationPanel.vue';
import ScanningPanel from './components/ScanningPanel.vue';
import ResultsPanel from './components/ResultsPanel.vue';
import SavedRankingPanel from './components/SavedRankingPanel.vue';
import LimitedPanel from './components/LimitedPanel.vue';
import ErrorPanel from './components/ErrorPanel.vue';
import { EXAMPLE_RANKING } from './data/example-ranking.js';
import { useCountdown } from './composables/useCountdown.js';
import { useScoringAvailability } from './composables/useScoringAvailability.js';
import { useMatchFlow } from './composables/useMatchFlow.js';
import { validateCvFile } from './utils/validate-cv-file.js';
import { evaluatedOfferDigests } from './utils/incremental-match.js';
import type { SearchCriteria } from './types/search-criteria.js';
import {
  forgetRanking, projectRankingOffers, rankingSnapshotIdentity, readRanking, saveRanking, SAVED_RANKING_KEY, SAVED_RANKING_TTL_MS,
} from './utils/saved-ranking.js';
import type { SavedRanking } from './utils/saved-ranking.js';

const {
  panel, selectedFile, cvRevision, isPreviewLoading, isReplacingCv, replacementError, reviewReplacement,
  previewMarkdown, previewError, hiddenPassages, detectedRole,
  checksLeft, quotaKnown, resetAt, errorMessage, results, analysedAt, report, rankingContext, incrementalFallback, attemptReturned, slowAnalysis, canRetry,
  resumeMatch, retryMatch,
  selectFile, replaceFile, preparePreview, runCheck, onQuotaReset, reset, editPreviewText, hidePreviewPassage, restorePreviewPassage
} = useMatchFlow();

const main = ref<HTMLElement | null>(null);
const route = ref(typeof window === 'undefined' ? '' : window.location.hash);
const exampleVisited = ref(route.value === '#exemple');
const uploadError = ref<string | null>(null);
const criteria = ref<SearchCriteria>({});
const savedRanking = ref<SavedRanking | null>(null);
const savedRankingMessage = ref<string | null>(null);
const requestedNewOnly = ref(false);
const canChooseNewOnly = computed(() => Boolean(savedRanking.value?.deviceKey && savedRanking.value.evaluatedOfferDigests?.length));
let saveGeneration = 0;
let savedRankingTimer: ReturnType<typeof setTimeout> | undefined;
const {
  availability, canUpload, message: availabilityMessage, checking: availabilityChecking,
  start: startAvailability, stop: stopAvailability, refresh: refreshAvailability,
} = useScoringAvailability();

function syncAvailability() {
  if (page.value === 'accueil') startAvailability();
  else stopAvailability();
}

const quota = computed(() => {
  if (availability.value?.ipQuotaEnabled === false) return 'Sans quota quotidien';
  if (!quotaKnown.value) return '2 essais par jour';
  const suffix = checksLeft.value === 1 ? 'essai disponible' : 'essais disponibles';
  return `${checksLeft.value} ${suffix}`;
});
const { label: countdown, start: startCountdown, stop: stopCountdown } = useCountdown('fr', onQuotaReset);

const analysisLink = computed(() => {
  if (panel.value === 'scanning') return '#analyse';
  if (panel.value === 'results') return '#classement';
  if (panel.value === 'limited') return '#quota';
  if (panel.value === 'error') return '#erreur';
  return selectedFile.value ? '#preparer' : null;
});

const analysisRoutes = ['#preparer', '#analyse', '#classement', '#quota', '#erreur'];
const page = computed(() => {
  if (route.value === '#exemple') return 'exemple';
  if (route.value === '#classement-sauvegarde') return 'saved-ranking';
  if (analysisRoutes.includes(route.value) && analysisLink.value) return 'analysis';
  return 'accueil';
});

function syncRoute() {
  route.value = window.location.hash;
  if (!analysisRoutes.includes(route.value)) return;
  const destination = analysisLink.value ?? '#accueil';
  if (route.value !== destination) {
    window.history.replaceState(null, '', destination);
    route.value = destination;
  }
}

function navigate(hash: string) {
  window.location.hash = hash;
  route.value = hash;
}

onMounted(() => {
  refreshSavedRanking();
  if (window.location.hash !== '#exemple' && window.location.hash !== '#classement-sauvegarde') {
    void resumeMatch();
    if (panel.value === 'scanning') navigate('#analyse');
  }
  syncRoute();
  syncAvailability();
  updatePage();
  if (resetAt.value) startCountdown(resetAt.value);
  window.addEventListener('hashchange', syncRoute);
  window.addEventListener('storage', onSavedStorageChange);
  document.addEventListener('visibilitychange', refreshSavedRanking);
});
onUnmounted(() => {
  stopAvailability();
  window.removeEventListener('hashchange', syncRoute);
  window.removeEventListener('storage', onSavedStorageChange);
  document.removeEventListener('visibilitychange', refreshSavedRanking);
  clearTimeout(savedRankingTimer);
});

watch(analysisLink, syncRoute);
watch(cvRevision, () => { requestedNewOnly.value = false; });
watch(canChooseNewOnly, active => { if (!active) requestedNewOnly.value = false; });
watch(page, syncAvailability);
watch(resetAt, (value) => {
  if (value) startCountdown(value);
  else stopCountdown();
});
watch([page, route], updatePage, { flush: 'post' });

function updatePage() {
  if (page.value === 'exemple') exampleVisited.value = true;
  document.title = page.value === 'exemple' ? 'QJFit · Exemple de classement'
    : page.value === 'saved-ranking' ? 'QJFit · Classement sauvegardé'
    : route.value === '#classement' ? 'QJFit · Mon classement'
    : route.value === '#preparer' ? 'QJFit · Préparer l’analyse'
    : route.value === '#analyse' ? 'QJFit · Analyse en cours'
    : route.value === '#quota' ? 'QJFit · Quota quotidien'
    : route.value === '#erreur' ? 'QJFit · Erreur'
    : 'QJFit · Accueil';
  window.scrollTo(0, 0);
  main.value?.focus?.({ preventScroll: true });
}

function rankingStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function refreshSavedRanking() {
  clearTimeout(savedRankingTimer);
  const storage = rankingStorage();
  savedRanking.value = storage ? readRanking(storage) : null;
  if (savedRanking.value) {
    const delay = Date.parse(savedRanking.value.savedAt) + SAVED_RANKING_TTL_MS - Date.now();
    // Browser timers are bounded to 2^31-1 ms; check again if it is farther away.
    savedRankingTimer = setTimeout(refreshSavedRanking, Math.max(1, Math.min(delay, 2_147_483_647)));
  }
}

function onSavedStorageChange(event: StorageEvent) {
  if (event.key === SAVED_RANKING_KEY || event.key === null) refreshSavedRanking();
}

async function saveCurrentRanking() {
  const operation = ++saveGeneration;
  const storage = rankingStorage();
  const date = analysedAt.value;
  const currentResults = results.value;
  const offers = projectRankingOffers(currentResults);
  const completed = rankingContext.value;
  const previous = storage ? readRanking(storage) : null;
  const snapshotIdentity = rankingSnapshotIdentity(previous);
  if (report.value?.analysisMode === 'new-only' &&
      (!completed?.sourceSnapshot || snapshotIdentity !== completed.sourceSnapshot)) {
    savedRankingMessage.value = 'Le suivi sauvegardé a changé ou a été effacé. Relancez une analyse complète pour sauvegarder un nouveau classement.';
    refreshSavedRanking();
    return;
  }
  let metadata = {};
  if (
    globalThis.crypto?.subtle && completed && (!completed.reusedDeviceKey || previous?.deviceKey === completed.context.deviceKey)
  ) {
    const { contextDigest, deviceKey } = completed.context;
    const old = report.value?.analysisMode === 'new-only' && previous?.contextDigest === contextDigest &&
      previous.deviceKey === deviceKey ? previous.evaluatedOfferDigests : undefined;
    const versions = await evaluatedOfferDigests(crypto.subtle, currentResults, old).catch(() => undefined);
    if (versions?.length) metadata = { contextDigest, deviceKey, evaluatedOfferDigests: versions };
  }
  // An erasure, expiry or another tab save while hashing may invalidate this save.
  if (operation !== saveGeneration || date !== analysedAt.value || currentResults !== results.value) return;
  const stillCurrent = storage ? readRanking(storage) : null;
  if (snapshotIdentity !== rankingSnapshotIdentity(stillCurrent)) {
    savedRankingMessage.value = 'Le suivi de cet appareil a changé. Sauvegardez de nouveau si vous le souhaitez.';
    refreshSavedRanking();
    return;
  }
  const saved = storage && date && offers && offers.length > 0 &&
    saveRanking(storage, { analysedAt: date, offers, ...metadata });
  savedRankingMessage.value = saved
    ? 'Classement sauvegardé sur cet appareil.'
    : 'Ce classement n’a pas pu être sauvegardé sur cet appareil.';
  if (saved) refreshSavedRanking();
}

function removeSavedRanking() {
  saveGeneration += 1;
  requestedNewOnly.value = false;
  const storage = rankingStorage();
  const removed = storage && forgetRanking(storage);
  savedRankingMessage.value = removed
    ? 'Classement effacé de cet appareil.'
    : 'Ce classement n’a pas pu être effacé sur cet appareil.';
  if (removed) refreshSavedRanking();
}

function selectFiles(files: FileList) {
  if (!canUpload.value) return;
  if (panel.value === 'scanning') return;
  const file = files.length === 1 ? files[0] : undefined;
  if (selectedFile.value && panel.value === 'upload') {
    uploadError.value = null;
    navigate('#preparer');
    void replaceFile(file ?? null);
    return;
  }
  if (!file || !validateCvFile(file).valid) {
    uploadError.value = 'Choisissez un seul fichier PDF ou DOCX de 5 Mo maximum.';
    return;
  }
  uploadError.value = null;
  reset();
  selectFile(file);
  navigate('#preparer');
  void preparePreview();
}

function removeFile() {
  reset();
  navigate('#accueil');
}

function changeAnalysisMode(event: Event) {
  requestedNewOnly.value = (event.currentTarget as HTMLInputElement).checked;
}

async function submit(searchCriteria: SearchCriteria) {
  if (isPreviewLoading.value) return;
  const rev = cvRevision.value;
  await runCheck(searchCriteria, {
    requestedNewOnly: requestedNewOnly.value,
    readSaved: () => {
      const storage = rankingStorage();
      return storage ? readRanking(storage) : null;
    },
  });
  if (cvRevision.value === rev && !selectedFile.value) {
    requestedNewOnly.value = false;
    criteria.value = {};
  }
}
</script>
