<template>
  <details class="offer" :open="initiallyOpen">
    <summary>
      <span class="score" :class="scoreTier(job.score)">{{ job.score }}<small>/100</small></span>
      <span class="offer-heading">
        <strong>{{ job.title }}</strong>
        <span class="meta">{{ job.company }} · {{ job.location }} · {{ contractLabel(job.contract) }} · {{ remoteLabel(job.remote) }}</span>
      </span>
    </summary>
    <div class="explain">
      <div class="meta">
        {{ sourceLabel(job.source) }}<template v-if="publication"> · {{ publication }}</template>
        <template v-if="salary"> · {{ salary }} brut/an</template>
      </div>
      <p>{{ job.summary }}</p>
      <template v-if="job.reasons.length">
        <b>Pourquoi cette note&nbsp;?</b>
        <p v-for="reason in job.reasons" :key="reason">{{ reason }}</p>
      </template>
      <blockquote v-if="job.citation">
        «&nbsp;{{ job.citation }}&nbsp;» <small>— CV fictif</small>
      </blockquote>
      <template v-if="job.gaps.length">
        <b>Compétences demandées à confirmer</b>
        <p v-for="gap in job.gaps" :key="gap">{{ gap }}</p>
      </template>
      <details v-if="job.full" class="offer-description">
        <summary>Description de l’offre</summary>
        <p>{{ job.full }}</p>
      </details>
      <a v-if="offerUrl" class="link" :href="offerUrl" target="_blank" rel="noopener noreferrer">
        Voir l’offre ↗
      </a>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { contractLabel, remoteLabel, scoreTier, sourceLabel, type MatchedJob } from '../types/job.js';

interface Props {
  job: MatchedJob;
  initiallyOpen: boolean;
}

const props = defineProps<Props>();
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' });
const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

const publication = computed(() => {
  const date = props.job.publishedAt ? new Date(props.job.publishedAt) : null;
  return date && Number.isFinite(date.getTime()) ? dateFormat.format(date) : null;
});

const salary = computed(() => {
  const { salaryMin, salaryMax } = props.job;
  if (salaryMax == null) return null;
  return salaryMin != null && salaryMin !== salaryMax
    ? `${euros.format(salaryMin)} – ${euros.format(salaryMax)}`
    : euros.format(salaryMax);
});

const offerUrl = computed(() => {
  return /^https?:\/\//i.test(props.job.url) ? props.job.url : null;
});
</script>
