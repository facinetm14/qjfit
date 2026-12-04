<template>
  <section class="inside">
    <a class="link" href="#accueil">← Accueil</a>
    <h1>{{ example ? 'Exemple de classement' : 'Mon classement' }}</h1>
    <p v-if="example" class="lede">Trois offres pour le CV fictif d’une développeuse backend à Nantes.</p>
    <p v-else-if="jobs.length" class="lede">
      {{ maximumScore < 50 ? 'Aucune des offres analysées n’atteint 50/100 pour votre CV.' : 'Les offres comparées à votre CV et les raisons de chaque note.' }}
    </p>
    <details v-if="example">
      <summary>Consulter le CV fictif</summary>
      <blockquote>{{ EXAMPLE_CV }}</blockquote>
    </details>
    <ResultsFilters
      v-if="jobs.length"
      v-model:min-score="minScore"
      v-model:contract="contract"
      v-model:remote="remote"
      v-model:source="source"
      v-model:recency="recencyWindow"
      :example="example"
      :contracts="availableContracts"
      :sources="availableSources"
    />
    <div v-if="jobs.length" class="row result-toolbar">
      <span class="label" aria-live="polite">{{ visibleJobs.length }} offre{{ visibleJobs.length > 1 ? 's' : '' }}</span>
      <label class="hint">
        Trier par
        <select v-model="sortOrder">
          <option value="score">Note</option>
          <option value="date">Date de publication</option>
        </select>
      </label>
    </div>
    <div class="offer-list">
      <ResultCard v-for="job in visibleJobs" :key="job.id" :job="job" :initially-open="example && job.id === jobs[0]?.id" />
      <p v-if="!jobs.length" class="selected">
        Aucune offre à afficher pour cette analyse.
        <a class="link" href="#accueil">Ajuster ma recherche</a>
      </p>
      <p v-else-if="!visibleJobs.length" class="selected">
        Aucune offre avec ces filtres.
        <button class="link" type="button" @click="resetFilters">Réinitialiser les filtres</button>
      </p>
    </div>
    <div class="row end">
      <a class="secondary" href="#accueil">← Retour à l’accueil</a>
      <button v-if="visibleJobs.length" class="link" type="button" @click="exportCsv">Exporter en CSV ↓</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, toRef } from 'vue';
import { EXAMPLE_CV } from '../data/example-ranking.js';
import { useJobFilters } from '../composables/useJobFilters.js';
import { jobsToCsv } from '../utils/export-csv.js';
import { downloadCsv } from '../utils/download-csv.js';
import type { ContractType, MatchedJob, RemotePolicy } from '../types/job.js';
import ResultsFilters from './ResultsFilters.vue';
import ResultCard from './ResultCard.vue';

interface Props {
  jobs: readonly MatchedJob[];
  example: boolean;
}

const props = defineProps<Props>();
const { minScore, sortOrder, recencyWindow, filteredJobs } = useJobFilters(toRef(props, 'jobs'));
const contract = ref<ContractType | ''>('');
const remote = ref<RemotePolicy | ''>('');
const source = ref('');

const availableContracts = computed(() => [...new Set(props.jobs.map(job => job.contract))]);
const availableSources = computed(() => [...new Set(props.jobs.map(job => job.source))]);
const maximumScore = computed(() => Math.max(...props.jobs.map(job => job.score)));
const visibleJobs = computed(() => filteredJobs.value.filter(job =>
  (!contract.value || job.contract === contract.value) &&
  (!remote.value || job.remote === remote.value) &&
  (!source.value || job.source === source.value)
));

function resetFilters() {
  minScore.value = 0;
  contract.value = '';
  remote.value = '';
  source.value = '';
  recencyWindow.value = 'all';
}

function exportCsv() {
  downloadCsv(jobsToCsv(visibleJobs.value), props.example ? 'qjfit-exemple.csv' : 'qjfit-classement.csv');
}
</script>
