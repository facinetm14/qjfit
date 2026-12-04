<template>
  <section class="inside">
    <a class="link" href="#accueil">← Accueil</a>
    <h1>Préparer l’analyse</h1>
    <p class="hint">Vérifiez le poste recherché et les critères avant de lancer l’analyse.</p>
    <div class="row selected">
      <b>{{ filename }}</b>
      <button class="link" type="button" @click="$emit('remove')">Retirer le CV</button>
    </div>
    <p v-if="loading" class="hint" role="status">Lecture du CV…</p>
    <div v-if="error" role="alert" class="err">
      {{ error }}
      <button class="link" type="button" @click="$emit('retry')">Réessayer</button>
    </div>
    <form @submit.prevent="$emit('submit')">
      <label class="field">
        Poste recherché
        <input v-model="targetRole" required maxlength="160" placeholder="Ex. Développeuse backend"
          :disabled="loading || !!error">
      </label>
      <details>
        <summary>Voir le texte qui sera envoyé</summary>
        <p v-if="loading" class="hint">Lecture du CV…</p>
        <blockquote v-else-if="markdown" class="cv-text">{{ markdown }}</blockquote>
      </details>
      <slot />
      <button type="submit" class="primary" :disabled="loading || !!error || !markdown || !targetRole.trim()">
        Lancer l’analyse →
      </button>
    </form>
  </section>
</template>

<script setup lang="ts">
interface Props {
  filename: string;
  loading: boolean;
  markdown: string | null;
  error: string | null;
}

defineProps<Props>();
defineEmits<{ remove: []; retry: []; submit: [] }>();
const targetRole = defineModel<string>({ required: true });
</script>
