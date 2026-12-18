<template>
  <section class="inside">
    <a class="link" href="#accueil">← Accueil</a>
    <h1>Classement sauvegardé</h1>
    <template v-if="ranking">
      <p class="lede">Analyse du <time :datetime="ranking.analysedAt">{{ analysisDate }}</time>.</p>
      <p class="hint">Ce classement est conservé sur cet appareil sans votre CV ni les justifications.</p>
      <ol class="offer-list">
        <li v-for="offer in ranking.offers" :key="offer.source + ':' + offer.offerId" class="selected">
          <strong>{{ offer.title }}</strong>
          <p>{{ offer.company }} · {{ offer.location }} · {{ offer.contract }} · {{ sourceLabel(offer.source) }}</p>
          <p>Note : {{ offer.score }}/100</p>
          <OfferAvailabilityLink :availability="availability.get(offer.offerId)" />
        </li>
      </ol>
      <button class="secondary" type="button" @click="$emit('forget')">Effacer de cet appareil</button>
    </template>
    <p v-else>Aucun classement sauvegardé sur cet appareil.</p>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import OfferAvailabilityLink from './OfferAvailabilityLink.vue';
import { useOfferAvailability } from '../composables/useOfferAvailability.js';
import type { SavedRanking } from '../utils/saved-ranking.js';
import { sourceLabel } from '../types/job.js';

const props = defineProps<{ ranking: SavedRanking | null; message: string | null }>();
defineEmits<{ forget: [] }>();
const availability = useOfferAvailability(() => props.ranking?.offers.map(offer => offer.offerId) ?? []);
const analysisDate = computed(() => props.ranking
  ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' })
    .format(new Date(props.ranking.analysedAt))
  : '');
</script>
