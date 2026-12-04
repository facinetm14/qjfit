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
    >
      <SearchCriteriaFields v-model:period="period" v-model:mode="mode" v-model:salary="salary" />
    </UploadPanel>

    <PreparationPanel
      v-if="page === 'analysis' && selectedFile && panel === 'upload'"
      v-model="targetRole"
      :filename="selectedFile.name"
      :loading="isPreviewLoading"
      :markdown="previewMarkdown"
      :error="previewError"
      @remove="removeFile"
      @retry="readCv(selectedFile)"
      @submit="submit"
    >
      <SearchCriteriaFields v-model:period="period" v-model:mode="mode" v-model:salary="salary" />
    </PreparationPanel>

    <ScanningPanel v-if="page === 'analysis' && panel === 'scanning'" />
    <ResultsPanel v-if="panel === 'results'" v-show="page === 'analysis'" :jobs="results" :example="false" />
    <LimitedPanel v-if="page === 'analysis' && panel === 'limited' && resetAt" :reset-at="resetAt" />
    <ErrorPanel v-if="page === 'analysis' && panel === 'error'" :message="errorMessage ?? 'Réessayez dans quelques instants.'" />
    <ResultsPanel v-show="page === 'exemple'" :jobs="EXAMPLE_RANKING" example />
  </main>
  <AppFooter :example="page === 'exemple'" />
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import AppHeader from './components/AppHeader.vue';
import AppFooter from './components/AppFooter.vue';
import UploadPanel from './components/UploadPanel.vue';
import PreparationPanel from './components/PreparationPanel.vue';
import SearchCriteriaFields from './components/SearchCriteriaFields.vue';
import ScanningPanel from './components/ScanningPanel.vue';
import ResultsPanel from './components/ResultsPanel.vue';
import LimitedPanel from './components/LimitedPanel.vue';
import ErrorPanel from './components/ErrorPanel.vue';
import { EXAMPLE_RANKING } from './data/example-ranking.js';
import { useMatchFlow } from './composables/useMatchFlow.js';
import { validateCvFile } from './utils/validate-cv-file.js';
import type { SearchCriteria } from './types/search-criteria.js';

const {
  panel, selectedFile, isPreviewLoading, previewMarkdown, previewError, detectedRole,
  checksLeft, quotaKnown, resetAt, errorMessage, results, selectFile, preparePreview, runCheck, reset
} = useMatchFlow();

const main = ref<HTMLElement | null>(null);
const route = ref(window.location.hash);
const targetRole = ref('');
const uploadError = ref<string | null>(null);
const period = ref<SearchCriteria['publishedWithinHours']>();
const mode = ref<SearchCriteria['remotePolicy']>();
const salary = ref<SearchCriteria['minimumSalary']>();
const quota = computed(() => {
  if (!quotaKnown.value) return '2 essais par jour';
  const suffix = checksLeft.value === 1 ? 'essai disponible' : 'essais disponibles';
  return `${checksLeft.value} ${suffix}`;
});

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
    history.replaceState(null, '', destination);
    route.value = destination;
  }
}

function navigate(hash: string) {
  window.location.hash = hash;
  route.value = hash;
}

onMounted(() => {
  syncRoute();
  window.addEventListener('hashchange', syncRoute);
});
onUnmounted(() => window.removeEventListener('hashchange', syncRoute));

watch(analysisLink, syncRoute);
watch([page, route], () => {
  document.title = page.value === 'exemple' ? 'QJFit · Exemple de classement'
    : route.value === '#classement' ? 'QJFit · Mon classement'
    : route.value === '#preparer' ? 'QJFit · Préparer l’analyse'
    : route.value === '#analyse' ? 'QJFit · Analyse en cours'
    : route.value === '#quota' ? 'QJFit · Quota quotidien'
    : route.value === '#erreur' ? 'QJFit · Erreur'
    : 'QJFit · Accueil';
  window.scrollTo(0, 0);
  main.value?.focus({ preventScroll: true });
}, { flush: 'post', immediate: true });

function selectFiles(files: FileList) {
  if (panel.value === 'scanning') return;
  const file = files[0];
  if (files.length !== 1 || !file || !validateCvFile(file).valid) {
    uploadError.value = 'Choisissez un seul fichier PDF ou DOCX de 5 Mo maximum.';
    return;
  }
  uploadError.value = null;
  reset();
  targetRole.value = '';
  selectFile(file);
  navigate('#preparer');
  void readCv(file);
}

async function readCv(file: File) {
  await preparePreview(file);
  if (selectedFile.value === file && !targetRole.value) {
    targetRole.value = detectedRole.value ?? '';
  }
}

function removeFile() {
  reset();
  targetRole.value = '';
  navigate('#accueil');
}

async function submit() {
  if (isPreviewLoading.value || !previewMarkdown.value || !targetRole.value.trim()) return;
  const check = runCheck({
    targetRole: targetRole.value.trim(),
    ...(period.value ? { publishedWithinHours: period.value } : {}),
    ...(mode.value ? { remotePolicy: mode.value } : {}),
    ...(salary.value !== undefined ? { minimumSalary: salary.value } : {})
  });
  targetRole.value = '';
  await check;
}
</script>
