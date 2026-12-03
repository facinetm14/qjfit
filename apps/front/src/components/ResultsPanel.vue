<template>
  <section v-if="report?.sent === 0" class="empty-state" lang="fr">
    <h1 class="headline">Aucune offre envoyée</h1>
    <p>Ajustez vos critères, puis réessayez.</p>
    <p v-if="attemptReturned">Votre essai est conservé.</p>
    <button class="btn btn-primary" type="button" @click="$emit('retry')">
      Revenir au dépôt du CV
    </button>
  </section>

  <section v-else>
    <p class="eyebrow">Match complete</p>
    <h1 class="headline" style="font-size: clamp(1.8rem, 3vw + 1rem, 2.6rem)">Your shortlist.</h1>

    <div class="results-top">
      <div class="results-count" v-if="report" lang="fr">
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
      <div v-if="!report || filteredJobs.length !== jobs.length" class="results-count">
        <b>{{ filteredJobs.length }}</b> of {{ jobs.length }} roles shown
      </div>
      <div class="spacer" />
      <select class="sort-select" v-model="sortOrder" aria-label="Sort results">
        <option value="score">Sort: score, high → low</option>
        <option value="date">Sort: newest first</option>
      </select>
      <button class="btn btn-ghost export-btn" type="button" :disabled="filteredJobs.length === 0" @click="exportCsv">
        Export CSV ↓
      </button>
    </div>

    <div class="results-layout">
      <ResultsFilters
        :min-score="minScore"
        :sources="sources"
        :contracts="contracts"
        :remote-policies="remotePolicies"
        :recency-window="recencyWindow"
        @update:min-score="minScore = $event"
        @toggle-source="toggleSource"
        @toggle-contract="toggleContract"
        @toggle-remote="toggleRemote"
        @update:recency-window="setRecencyWindow"
      />

      <div class="cards">
        <ResultCard v-for="(job, idx) in filteredJobs" :key="job.id" :job="job" :index="idx" />

        <div v-if="filteredJobs.length === 0" class="empty-state">
          <p>No roles clear that bar today.</p>
          <p class="n">Try lowering the minimum score, or widening your filters.</p>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { toRef } from 'vue';
import ResultsFilters from './ResultsFilters.vue';
import ResultCard from './ResultCard.vue';
import { useJobFilters } from '../composables/useJobFilters.js';
import { jobsToCsv } from '../utils/export-csv.js';
import { downloadCsv } from '../utils/download-csv.js';
import type { MatchedJob } from '../types/job.js';
import type { ApiScoringReport } from '../types/match-api.js';

interface Props {
  jobs: readonly MatchedJob[];
  report?: ApiScoringReport | undefined;
  attemptReturned: boolean;
}

const props = defineProps<Props>();
defineEmits<{ retry: [] }>();

const jobsRef = toRef(props, 'jobs');
const {
  minScore,
  sources,
  contracts,
  remotePolicies,
  recencyWindow,
  sortOrder,
  filteredJobs,
  toggleSource,
  toggleContract,
  toggleRemote,
  setRecencyWindow
} = useJobFilters(jobsRef);

function exportCsv() {
  downloadCsv(jobsToCsv(filteredJobs.value), 'qjfit-matches.csv');
}
</script>

<style scoped>
.results-top {
  display: flex;
  align-items: center;
  gap: var(--space-5);
  flex-wrap: wrap;
  border-bottom: 1px solid var(--ink-line);
  padding-bottom: var(--space-5);
  margin-bottom: var(--space-6);
}
.results-count {
  font-family: var(--font-mono);
  font-size: 0.9rem;
  color: var(--cream-text);
  font-variant-numeric: tabular-nums;
}
.results-count b {
  color: var(--stamp-blue-bright);
}
.results-top .spacer {
  flex: 1;
}
.sort-select {
  font-family: var(--font-mono);
  font-size: 0.8rem;
  background: var(--ink-800);
  color: var(--cream-text);
  border: 1px solid var(--ink-line);
  border-radius: 4px;
  padding: var(--space-2) var(--space-3);
}
.export-btn {
  font-family: var(--font-mono);
  font-size: 0.8rem;
  padding: var(--space-2) var(--space-4);
}

.results-layout {
  display: grid;
  grid-template-columns: 15rem 1fr;
  gap: var(--space-7);
  align-items: start;
}
@media (max-width: 860px) {
  .results-layout {
    grid-template-columns: 1fr;
  }
}

.cards {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.empty-state {
  text-align: center;
  padding: var(--space-8) 0;
  color: var(--dim-text);
}
.empty-state .headline {
  margin-inline: auto;
}
.empty-state .n {
  font-family: var(--font-mono);
  font-size: 0.85rem;
}
</style>
