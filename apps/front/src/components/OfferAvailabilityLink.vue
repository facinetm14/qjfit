<template>
  <a v-if="link" class="link" :href="link.href" target="_blank" rel="noopener noreferrer">
    Voir l’offre sur {{ link.source }} ↗
  </a>
  <span v-else-if="availability?.status === 'closed'" class="meta">Offre clôturée</span>
  <span v-else class="meta">Disponibilité non vérifiée</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { sourceLabel } from '../types/job.js';
import { officialOfferLink, type OfferAvailability } from '../utils/offer-availability.js';

const props = defineProps<{ availability?: OfferAvailability | undefined }>();
const link = computed(() => {
  const status = props.availability;
  if (status?.status !== 'active') return null;
  const href = officialOfferLink(status.source, status.url);
  return href ? { href, source: sourceLabel(status.source) } : null;
});
</script>
