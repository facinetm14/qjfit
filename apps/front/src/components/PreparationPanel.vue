<template>
  <section class="inside">
    <a class="link" href="#accueil">← Accueil</a>
    <h1>Préparer l’analyse</h1>
    <p class="hint">Vérifiez le texte extrait de votre CV avant de lancer l’analyse.</p>
    <div class="row selected">
      <b>CV retenu : {{ filename }}</b>
      <div>
        <button class="link" type="button" @click="replacementInput?.click()">Remplacer le CV</button>
        <button class="link" type="button" @click="$emit('remove')">Retirer le CV</button>
      </div>
      <input ref="replacementInput" hidden type="file" accept=".pdf,.docx" @change="pickReplacement">
    </div>
    <p v-if="loading" class="hint" role="status">{{ replacing ? 'Lecture du nouveau CV…' : 'Lecture du CV…' }}</p>
    <p v-if="replacementError" class="err" role="alert">{{ replacementError }} CV conservé : {{ filename }}.</p>
    <p v-if="reviewReplacement" class="hint" role="status">
      Les masquages du précédent CV ne s’appliquent pas au nouveau. Vérifiez le texte avant de lancer l’analyse.
    </p>
    <div v-if="error" role="alert" class="err">
      {{ error }}
      <button class="link" type="button" @click="$emit('retry')" :disabled="loading">Réessayer</button>
    </div>
    <form @submit.prevent="submit">
      <details v-if="markdown !== null">
        <summary>Voir le texte qui sera envoyé</summary>
        <CvTextPreview
          :key="cvRevision ?? 0"
          :markdown="markdown"
          :hidden-passages="hiddenPassages"
          @edit="$emit('edit', $event)"
          @hide="$emit('hide', $event)"
          @restore="$emit('restore', $event)"
        />
      </details>
      <fieldset class="criteria" :disabled="loading">
        <legend>Critères de recherche facultatifs</legend>
        <label class="field">
          Poste recherché
          <input name="targetRole" :value="visibleRole" maxlength="160"
            placeholder="Ex. Développeuse backend" :aria-describedby="roleHelpId" @input="updateRole">
        </label>
        <small :id="roleHelpId">Si ce champ est vide, le poste est détecté à partir du CV analysé.</small>
        <div class="criteria-fields">
          <label class="field">
            Date de publication
            <select name="publishedWithinHours" :value="criteria.publishedWithinHours ?? ''" @change="updatePeriod">
              <option value="">Toutes les dates</option>
              <option value="24">Dernières 24 h</option>
              <option value="48">Dernières 48 h</option>
              <option value="72">Dernières 72 h</option>
            </select>
          </label>
          <label class="field">
            Mode de travail
            <select name="remotePolicy" :value="criteria.remotePolicy ?? ''" @change="updateRemote">
              <option value="">Tous les modes</option>
              <option value="Hybrid">Hybride</option>
              <option value="Full">Télétravail intégral</option>
              <option value="OnSite">Sur site</option>
            </select>
          </label>
          <label class="field">
            Salaire minimum (brut annuel en €)
            <input name="minimumSalary" :value="criteria.minimumSalary ?? ''" type="number"
              step="1" min="0" max="999999999" placeholder="Sans minimum"
              :aria-describedby="salaryHelpId" @input="updateSalary">
          </label>
        </div>
        <small :id="salaryHelpId">
          Seule la borne haute du salaire fixe brut annuel annoncé est comparée. Les salaires inconnus
          ou estimés, les tarifs journaliers et les forfaits ne sont pas retenus avec un minimum.
        </small>
      </fieldset>
      <slot name="analysis-mode" />
      <button v-if="error" class="secondary" type="submit" :disabled="!canSubmitFile">
        Analyser le fichier sans aperçu
      </button>
      <button v-else type="submit" class="primary" :disabled="!canSubmit">
        Lancer l’analyse →
      </button>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import CvTextPreview from './CvTextPreview.vue';
import type { SearchCriteria } from '../types/search-criteria.js';
import type { HiddenPassage, TextRange } from '../utils/cv-preview.js';

interface Props {
  filename: string;
  cvRevision?: number;
  loading: boolean;
  replacing?: boolean;
  replacementError?: string | null;
  reviewReplacement?: boolean;
  markdown: string | null;
  detectedRole?: string | null;
  error: string | null;
  hiddenPassages: readonly HiddenPassage[];
}

const props = defineProps<Props>();
const emit = defineEmits<{
  remove: []; replace: [File]; retry: []; submit: [SearchCriteria]; edit: [string]; hide: [TextRange]; restore: [number];
}>();
const criteria = defineModel<SearchCriteria>('criteria', { default: () => ({}) });
const roleHelpId = useId();
const salaryHelpId = useId();
const replacementInput = ref<HTMLInputElement | null>(null);

function pickReplacement(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (file) emit('replace', file);
  input.value = '';
}
const canSubmit = computed(() => !props.loading && Boolean(props.markdown?.trim()));
const canSubmitFile = computed(() => !props.loading && props.markdown === null && Boolean(props.error));
const visibleRole = computed(() => criteria.value.targetRole ?? props.detectedRole?.trim().slice(0, 160) ?? '');

function updateRole(event: Event) {
  criteria.value = { ...criteria.value, targetRole: (event.currentTarget as HTMLInputElement).value };
}

function updatePeriod(event: Event) {
  const value = (event.currentTarget as HTMLSelectElement).value;
  const publishedWithinHours = value === '24' || value === '48' || value === '72' ? value : undefined;
  criteria.value = { ...criteria.value, publishedWithinHours };
}

function updateRemote(event: Event) {
  const value = (event.currentTarget as HTMLSelectElement).value;
  const remotePolicy = value === 'Full' || value === 'Hybrid' || value === 'OnSite' ? value : undefined;
  criteria.value = { ...criteria.value, remotePolicy };
}

function updateSalary(event: Event) {
  const { value } = event.currentTarget as HTMLInputElement;
  criteria.value = { ...criteria.value, minimumSalary: value === '' ? undefined : Number(value) };
}

function submit() {
  if (!canSubmit.value && !canSubmitFile.value) return;
  const { publishedWithinHours, remotePolicy, minimumSalary } = criteria.value;
  const filters = {
    ...(publishedWithinHours !== undefined ? { publishedWithinHours } : {}),
    ...(remotePolicy !== undefined ? { remotePolicy } : {}),
    ...(minimumSalary !== undefined ? { minimumSalary } : {})
  };
  const role = visibleRole.value.trim();
  emit('submit', role ? { ...filters, targetRole: role } : filters);
}
</script>

<style scoped>
.criteria {
  min-width: 0;
  margin: 16px 0;
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
}
.criteria-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: 12px;
  margin: 12px 0 6px;
}
</style>
