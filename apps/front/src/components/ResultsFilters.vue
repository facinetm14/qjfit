<template>
  <details class="controls">
    <summary>Filtrer les offres</summary>
    <div class="filters">
      <label class="field">
        Note minimum
        <select v-model="minScore">
          <option :value="0">Toutes les notes</option>
          <option :value="50">50 / 100</option>
          <option :value="75">75 / 100</option>
          <option :value="90">90 / 100</option>
        </select>
      </label>
      <label class="field">
        Contrat
        <select v-model="contract">
          <option value="">Tous</option>
          <option v-for="option in contracts" :key="option" :value="option">{{ contractLabel(option) }}</option>
        </select>
      </label>
      <label class="field">
        Mode de travail
        <select v-model="remote">
          <option value="">Tous</option>
          <option v-for="option in ALL_REMOTE" :key="option" :value="option">{{ remoteLabel(option) }}</option>
        </select>
      </label>
      <label v-if="sources.length > 1" class="field">
        Source
        <select v-model="source">
          <option value="">Toutes les sources</option>
          <option v-for="option in sources" :key="option" :value="option">{{ sourceLabel(option) }}</option>
        </select>
      </label>
      <label v-if="!example" class="field">
        Période de publication
        <select v-model="recency">
          <option v-for="option in ALL_RECENCY_WINDOWS" :key="option" :value="option">{{ recencyWindowLabel(option) }}</option>
        </select>
      </label>
    </div>
  </details>
</template>

<script setup lang="ts">
import {
  ALL_RECENCY_WINDOWS, ALL_REMOTE, contractLabel, recencyWindowLabel, remoteLabel, sourceLabel,
  type ContractType, type RecencyWindow, type RemotePolicy
} from '../types/job.js';

interface Props {
  example: boolean;
  contracts: readonly ContractType[];
  sources: readonly string[];
}

defineProps<Props>();
const minScore = defineModel<number>('minScore', { required: true });
const contract = defineModel<ContractType | ''>('contract', { required: true });
const remote = defineModel<RemotePolicy | ''>('remote', { required: true });
const source = defineModel<string>('source', { required: true });
const recency = defineModel<RecencyWindow>('recency', { required: true });
</script>
