<template>
  <details class="controls">
    <summary>Filtrer les offres</summary>
    <div class="filters">
      <div class="filter-group">
        <label :for="scoreId" style="margin-bottom: 2px">Note minimum</label>
        <input
          :id="scoreId"
          type="range"
          min="0"
          max="100"
          step="5"
          :value="minScore"
          @input="$emit('update:minScore', Number(($event.target as HTMLInputElement).value))"
        />
        <div class="range-value"><span>{{ minScore }}</span><span>100</span></div>
      </div>

      <fieldset v-if="!example">
        <legend>Source</legend>
        <label v-for="value in sourceOptions" :key="value">
          <input type="checkbox" :checked="sources.includes(value)" @change="$emit('toggle-source', value)" />
          {{ sourceLabel(value) }}
        </label>
      </fieldset>

      <fieldset>
        <legend>Contrat</legend>
        <div class="chip-row">
          <button
            v-for="value in contractOptions"
            :key="value"
            type="button"
            class="chip-toggle"
            :aria-pressed="contracts.includes(value)"
            @click="$emit('toggle-contract', value)"
          >
            {{ value }}
          </button>
        </div>
      </fieldset>

      <div v-if="!example" class="field">
        <label :for="recencyId">Période de collecte</label>
        <select :id="recencyId" :value="recencyWindow" @change="updateRecency">
          <option v-for="value in recencyOptions" :key="value" :value="value">
            {{ recencyLabels[value] }}
          </option>
        </select>
      </div>

      <div v-if="!example" class="field">
        <label :for="publicationId">Période de publication</label>
        <select :id="publicationId" :value="publicationWindow" @change="updatePublicationWindow">
          <option v-for="value in recencyOptions" :key="value" :value="value">
            {{ recencyLabels[value] }}
          </option>
        </select>
      </div>

      <fieldset>
        <legend>Mode de travail</legend>
        <div class="chip-row">
          <button
            v-for="value in remoteOptions"
            :key="value"
            type="button"
            class="chip-toggle"
            :aria-pressed="remotePolicies.includes(value)"
            @click="$emit('toggle-remote', value)"
          >
            {{ remoteLabels[value] }}
          </button>
        </div>
      </fieldset>
    </div>
  </details>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import type { ContractType, JobSource, RecencyWindow, RemotePolicy } from '../types/job.js';
import {
  ALL_CONTRACTS,
  ALL_RECENCY_WINDOWS,
  ALL_REMOTE,
  ALL_SOURCES,
  sourceLabel
} from '../types/job.js';

interface Props {
  example: boolean;
  minScore: number;
  sources: readonly JobSource[];
  contracts: readonly ContractType[];
  remotePolicies: readonly RemotePolicy[];
  recencyWindow: RecencyWindow;
  publicationWindow: RecencyWindow;
}

defineProps<Props>();
const emit = defineEmits<{
  (e: 'update:minScore', value: number): void;
  (e: 'toggle-source', value: JobSource): void;
  (e: 'toggle-contract', value: ContractType): void;
  (e: 'toggle-remote', value: RemotePolicy): void;
  (e: 'update:recencyWindow', value: RecencyWindow): void;
  (e: 'update:publicationWindow', value: RecencyWindow): void;
}>();

const scoreId = useId();
const recencyId = useId();
const publicationId = useId();
const remoteLabels: Readonly<Record<RemotePolicy, string>> = {
  Full: 'Télétravail complet', Hybrid: 'Hybride', OnSite: 'Sur site', Unknown: 'Non renseigné'
};
const recencyLabels: Readonly<Record<RecencyWindow, string>> = {
  all: 'Toutes les dates', '24h': '24 dernières heures', '3d': '3 derniers jours',
  '7d': '7 derniers jours', '14d': '14 derniers jours'
};

function updateRecency(event: Event) {
  emit('update:recencyWindow', (event.currentTarget as HTMLSelectElement).value as RecencyWindow);
}

function updatePublicationWindow(event: Event) {
  emit('update:publicationWindow', (event.currentTarget as HTMLSelectElement).value as RecencyWindow);
}

const sourceOptions = ALL_SOURCES;
const contractOptions = ALL_CONTRACTS;
const remoteOptions = ALL_REMOTE;
const recencyOptions = ALL_RECENCY_WINDOWS;
</script>

<style scoped>
.filters { align-items: start; }
.filter-group, fieldset {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 8px 12px;
}
.filter-group label, legend { font-weight: 620; }
fieldset { margin: 0; }
fieldset label { display: flex; align-items: center; gap: 8px; }
input[type='checkbox'], input[type='range'] { accent-color: var(--accent); }
input[type='checkbox'] { min-height: 24px; }
input[type='range'] { display: block; padding: 0; min-height: 24px; }
.range-value, .chip-row { display: flex; gap: 8px; }
.range-value { justify-content: space-between; color: var(--muted); }
.chip-row { flex-wrap: wrap; }
.chip-toggle {
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 18px;
  min-height: 36px;
  padding: 4px 10px;
}
.chip-toggle[aria-pressed='true'] {
  background: var(--soft);
  border-color: var(--accent);
}
</style>
