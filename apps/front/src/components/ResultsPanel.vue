<template>
  <section class="inside">
    <a class="link" href="#accueil">← Accueil</a>
    <h1>{{ example ? 'Exemple de classement' : 'Mon classement' }}</h1>
    <p v-if="example" class="lede">Trois offres pour le CV fictif d’une développeuse backend à Nantes.</p>
    <p v-else-if="jobs.length" class="lede">
      {{ maximumScore < 50 ? 'Aucune des offres analysées n’atteint 50/100 pour votre CV.' : 'Les offres comparées à votre CV et les raisons de chaque note.' }}
    </p>
    <p v-if="quota" class="hint">{{ quota }}</p>
    <div v-if="report && report.sent > 0" class="hint">
      <p v-if="report.evaluated === report.sent">
        {{ report.evaluated }} {{ report.evaluated === 1 ? 'offre analysée' : 'offres analysées' }}
        sur {{ report.eligible }} {{ report.eligible === 1 ? 'admissible' : 'admissibles' }}
      </p>
      <template v-else>
        <p>
          {{ report.evaluated }} {{ report.evaluated === 1 ? 'offre évaluée' : 'offres évaluées' }} sur {{ report.sent }}
        </p>
        <p>{{ report.sent }} offres envoyées sur {{ report.eligible }} admissibles</p>
      </template>
    </div>
    <details v-if="example">
      <summary>Consulter le CV fictif</summary>
      <blockquote>{{ EXAMPLE_CV }}</blockquote>
    </details>
    <ResultsFilters
      v-if="jobs.length"
      :min-score="minScore"
      :sources="sources"
      :contracts="contracts"
      :remote-policies="remotePolicies"
      :recency-window="recencyWindow"
      v-model:publication-window="publicationWindow"
      :example="example"
      @update:min-score="minScore = $event"
      @toggle-source="toggleSource"
      @toggle-contract="toggleContract"
      @toggle-remote="toggleRemote"
      @update:recency-window="setRecencyWindow"
    />
    <div v-if="jobs.length" class="row result-toolbar">
      <span class="label" aria-live="polite">{{ filteredJobs.length }} offre{{ filteredJobs.length > 1 ? 's' : '' }}</span>
      <label class="hint">
        Trier par
        <select v-model="sortOrder">
          <option value="score">Note</option>
          <option v-if="!example" value="date">Date de collecte</option>
          <option value="publication">Date de publication</option>
        </select>
      </label>
    </div>
    <div class="offer-list">
      <ResultCard v-for="job in filteredJobs" :key="job.id" :job="job" :example="example"
        :availability="availability.get(job.id)" :initially-open="example && job.id === jobs[0]?.id" />
      <div v-if="!jobs.length" class="selected">
        <strong>Aucune offre envoyée</strong>
        <p>Vérifiez le poste et la mobilité indiqués dans votre CV, puis réessayez.</p>
        <p v-if="attemptReturned">Votre essai est conservé.</p>
      </div>
      <p v-else-if="!filteredJobs.length" class="selected">
        Aucune offre avec ces filtres.
        <button class="link" type="button" @click="resetFilters">Réinitialiser les filtres</button>
      </p>
    </div>
    <div class="row end">
      <a class="secondary" href="#accueil">{{ jobs.length ? '← Retour à l’accueil' : 'Revenir au dépôt du CV' }}</a>
      <button v-if="filteredJobs.length" class="link" type="button" @click="exportCsv">Exporter en CSV ↓</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, toRef } from 'vue';
import { EXAMPLE_CV } from '../data/example-ranking.js';
import { useJobFilters } from '../composables/useJobFilters.js';
import { useOfferAvailability } from '../composables/useOfferAvailability.js';
import { jobsToCsv } from '../utils/export-csv.js';
import { downloadCsv } from '../utils/download-csv.js';
import { ALL_CONTRACTS, ALL_REMOTE, ALL_SOURCES, type MatchedJob } from '../types/job.js';
import type { ApiScoringReport } from '../types/match-api.js';
import ResultsFilters from './ResultsFilters.vue';
import ResultCard from './ResultCard.vue';

interface Props {
  jobs: readonly MatchedJob[];
  example: boolean;
  checkAvailability?: boolean;
  report?: ApiScoringReport | undefined;
  attemptReturned?: boolean;
  quota?: string;
}

const props = withDefaults(defineProps<Props>(), { checkAvailability: true });
const availability = useOfferAvailability(() =>
  props.example || props.checkAvailability === false ? [] : props.jobs.map(job => job.id));

const {
  minScore, sources, contracts, remotePolicies, recencyWindow, publicationWindow, sortOrder, filteredJobs,
  toggleSource, toggleContract, toggleRemote, setRecencyWindow
} = useJobFilters(toRef(props, 'jobs'));
const maximumScore = computed(() => Math.max(...props.jobs.map(job => job.score)));

function resetFilters() {
  minScore.value = 0;
  contracts.value = [...ALL_CONTRACTS];
  remotePolicies.value = [...ALL_REMOTE];
  sources.value = [...ALL_SOURCES];
  recencyWindow.value = 'all';
  publicationWindow.value = 'all';
}

function exportCsv() {
  const currentAvailability = props.example ? undefined : availability.value;
  downloadCsv(jobsToCsv(filteredJobs.value, currentAvailability), props.example ? 'qjfit-exemple.csv' : 'qjfit-matches.csv');
}
</script>
