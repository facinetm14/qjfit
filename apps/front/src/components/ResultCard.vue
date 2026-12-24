<template>
  <details class="offer" :open="initiallyOpen">
    <summary>
      <span class="score" :class="scoreTier(job.score)">{{ job.score }}<small>/100</small></span>
      <span class="offer-heading">
        <strong>{{ job.title }}</strong>
        <span class="meta">{{ job.company }} · {{ job.location }} · {{ job.contract }} · {{ remotePolicyLabel(job.remote) }}</span>
      </span>
    </summary>
    <div class="explain">
      <div class="meta">
        {{ example ? 'Offre fictive' : sourceLabel(job.source) }} ·
        <template v-if="publicationDate">
          Publiée le <time :datetime="job.publishedAt">{{ publicationDate }}</time>
        </template>
        <template v-else>Collectée {{ relativeTime.format(-job.daysAgo, 'day') }}</template>
      </div>
      <p v-if="publishedSalary"><b>Rémunération :</b> {{ publishedSalary }}</p>
      <p v-if="salaryMinimumExplanation">{{ salaryMinimumExplanation }}</p>
      <p>{{ job.summary }}</p>
      <template v-if="job.skillEvidence === undefined && job.reasons.length">
        <b>Pourquoi cette note&nbsp;?</b>
        <p v-for="reason in job.reasons" :key="reason">{{ reason }}</p>
      </template>
      <section v-if="job.skillEvidence !== undefined" aria-label="Preuves du CV">
        <b>Preuves du CV</b>
        <dl v-if="job.skillEvidence.length">
          <div v-for="({ skill, level, excerpt }, index) in job.skillEvidence" :key="index">
            <dt>{{ skill }} · Niveau estimé : {{ level }}</dt>
            <dd><blockquote>{{ excerpt }}</blockquote></dd>
          </div>
        </dl>
        <p v-else>Aucun extrait du CV vérifié.</p>
      </section>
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
      <OfferAvailabilityLink v-if="!example" :availability="availability" />
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import OfferAvailabilityLink from './OfferAvailabilityLink.vue';
import type { OfferAvailability } from '../utils/offer-availability.js';
import { explainSalaryMinimum, formatPublishedSalary } from '../utils/published-salary.js';
import { remotePolicyLabel, scoreTier, sourceLabel, type MatchedJob } from '../types/job.js';

interface Props {
  job: MatchedJob;
  initiallyOpen: boolean;
  availability?: OfferAvailability | undefined;
  example?: boolean;
}

const props = defineProps<Props>();
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' });
const relativeTime = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' });

const publicationDate = computed(() => {
  const date = props.job.publishedAt ? new Date(props.job.publishedAt) : null;
  return date && Number.isFinite(date.getTime())
    ? dateFormat.format(date)
    : null;
});

const publishedSalary = computed(() => formatPublishedSalary(props.job));
const salaryMinimumExplanation = computed(() => explainSalaryMinimum(props.job, props.job.appliedMinimumSalary));

</script>
