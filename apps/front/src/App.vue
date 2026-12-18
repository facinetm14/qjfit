<template>
  <a class="skip" href="#main" @click.prevent="main?.focus()">Aller au contenu</a>
  <AppHeader :page="page" :analysis-link="analysisLink" />
  <main id="main" ref="main" tabindex="-1">
    <UploadPanel
      v-if="page === 'accueil'"
      :scanning="panel === 'scanning'"
      :quota="quota"
      :file-error="uploadError"
      @files="selectFiles"
    />

    <PreparationPanel
      v-if="page === 'analysis' && selectedFile && panel === 'upload'"
      :filename="selectedFile.name"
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
    />

    <ScanningPanel v-if="page === 'analysis' && panel === 'scanning'" :slow="slowAnalysis" />
    <ResultsPanel
      v-if="panel === 'results'"
      v-show="page === 'analysis'"
      :jobs="results"
      :report="report"
      :attempt-returned="attemptReturned"
      :quota="quota"
      :example="false"
    />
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
import LimitedPanel from './components/LimitedPanel.vue';
import ErrorPanel from './components/ErrorPanel.vue';
import { EXAMPLE_RANKING } from './data/example-ranking.js';
import { useCountdown } from './composables/useCountdown.js';
import { useMatchFlow } from './composables/useMatchFlow.js';
import { validateCvFile } from './utils/validate-cv-file.js';
import type { SearchCriteria } from './types/search-criteria.js';

const {
  panel, selectedFile, isPreviewLoading, isReplacingCv, replacementError, reviewReplacement,
  previewMarkdown, previewError, hiddenPassages, detectedRole,
  checksLeft, quotaKnown, resetAt, errorMessage, results, report, attemptReturned, slowAnalysis, canRetry,
  resumeMatch, retryMatch,
  selectFile, replaceFile, preparePreview, runCheck, onQuotaReset, reset, editPreviewText, hidePreviewPassage, restorePreviewPassage
} = useMatchFlow();

const main = ref<HTMLElement | null>(null);
const route = ref(typeof window === 'undefined' ? '' : window.location.hash);
const exampleVisited = ref(route.value === '#exemple');
const uploadError = ref<string | null>(null);
const criteria = ref<SearchCriteria>({});
const quota = computed(() => {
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
  if (window.location.hash !== '#exemple') {
    void resumeMatch();
    if (panel.value === 'scanning') navigate('#analyse');
  }
  syncRoute();
  updatePage();
  if (resetAt.value) startCountdown(resetAt.value);
  window.addEventListener('hashchange', syncRoute);
});
onUnmounted(() => window.removeEventListener('hashchange', syncRoute));

watch(analysisLink, syncRoute);
watch(resetAt, (value) => {
  if (value) startCountdown(value);
  else stopCountdown();
});
watch([page, route], updatePage, { flush: 'post' });

function updatePage() {
  if (page.value === 'exemple') exampleVisited.value = true;
  document.title = page.value === 'exemple' ? 'QJFit · Exemple de classement'
    : route.value === '#classement' ? 'QJFit · Mon classement'
    : route.value === '#preparer' ? 'QJFit · Préparer l’analyse'
    : route.value === '#analyse' ? 'QJFit · Analyse en cours'
    : route.value === '#quota' ? 'QJFit · Quota quotidien'
    : route.value === '#erreur' ? 'QJFit · Erreur'
    : 'QJFit · Accueil';
  window.scrollTo(0, 0);
  main.value?.focus({ preventScroll: true });
}

function selectFiles(files: FileList) {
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

function submit(searchCriteria: SearchCriteria) {
  if (isPreviewLoading.value) return;
  void runCheck(searchCriteria);
  criteria.value = {};
}
</script>
