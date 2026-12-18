<template>
  <section class="inside">
    <a class="link" href="#accueil">← Accueil</a>
    <h1>Préparer l’analyse</h1>
    <p class="hint">Vérifiez le texte extrait de votre CV avant de lancer l’analyse.</p>
    <div class="row selected">
      <b>{{ filename }}</b>
      <button class="link" type="button" @click="$emit('remove')">Retirer le CV</button>
    </div>
    <p v-if="loading" class="hint" role="status">Lecture du CV…</p>
    <div v-if="error" role="alert" class="err">
      {{ error }}
      <button class="link" type="button" @click="$emit('retry')">Réessayer</button>
    </div>
    <form @submit.prevent="submit">
      <details v-if="markdown !== null">
        <summary>Voir le texte qui sera envoyé</summary>
        <CvTextPreview
          :markdown="markdown"
          :hidden-passages="hiddenPassages"
          @edit="$emit('edit', $event)"
          @hide="$emit('hide', $event)"
          @restore="$emit('restore', $event)"
        />
      </details>
      <button v-if="error" class="secondary" type="button" @click="submit">
        Analyser le fichier sans aperçu
      </button>
      <button v-else type="submit" class="primary" :disabled="!canSubmit">
        Lancer l’analyse →
      </button>
    </form>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import CvTextPreview from './CvTextPreview.vue';
import type { HiddenPassage, TextRange } from '../utils/cv-preview.js';

interface Props {
  filename: string;
  loading: boolean;
  markdown: string | null;
  error: string | null;
  hiddenPassages: readonly HiddenPassage[];
}

const props = defineProps<Props>();
const emit = defineEmits<{ remove: []; retry: []; submit: []; edit: [string]; hide: [TextRange]; restore: [number] }>();
const canSubmit = computed(() => !props.loading && Boolean(props.markdown?.trim()));
const canSubmitFile = computed(() => !props.loading && props.markdown === null && Boolean(props.error));

function submit() {
  if (canSubmit.value || canSubmitFile.value) emit('submit');
}
</script>
