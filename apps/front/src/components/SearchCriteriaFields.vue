<template>
  <fieldset class="criteria">
    <legend>Filtres avant analyse</legend>
    <label class="field">
      Date de publication
      <select v-model="period">
        <option :value="undefined">Toutes les dates</option>
        <option value="24">Dernières 24 h</option>
        <option value="48">Dernières 48 h</option>
        <option value="72">Dernières 72 h</option>
      </select>
    </label>
    <label class="field">
      Mode de travail
      <select v-model="mode">
        <option :value="undefined">Tous les modes</option>
        <option value="Hybrid">Hybride</option>
        <option value="Full">Télétravail intégral</option>
        <option value="OnSite">Sur site</option>
      </select>
    </label>
    <label class="field">
      Salaire fixe minimum (brut annuel)
      <span class="money">
        <input :value="salary ?? ''" type="number" step="1" min="0" max="999999999"
          placeholder="Sans minimum" :aria-describedby="helpId" @input="updateSalary">
        <span aria-hidden="true">€</span>
      </span>
    </label>
    <small :id="helpId">Un minimum exclut les offres sans salaire fixe annoncé.</small>
  </fieldset>
</template>

<script setup lang="ts">
import { useId } from 'vue';
import type { SearchCriteria } from '../types/search-criteria.js';

const helpId = useId();
const period = defineModel<SearchCriteria['publishedWithinHours']>('period');
const mode = defineModel<SearchCriteria['remotePolicy']>('mode');
const salary = defineModel<SearchCriteria['minimumSalary']>('salary');

function updateSalary(event: Event) {
  const input = event.target as HTMLInputElement;
  salary.value = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : undefined;
}
</script>
