<template>
  <section class="inside status">
    <h1>L’analyse a échoué</h1>
    <p class="lede" role="alert">{{ message }}</p>
    <p v-if="attemptReturned">Votre essai vous a été rendu.</p>
    <p class="hint">{{ quota }}</p>
    <button v-if="canRetry" type="button" class="secondary" @click="$emit('retry')">Réessayer</button>
    <a class="secondary" href="#accueil">← Retour à l’accueil</a>
  </section>
</template>

<script setup lang="ts">
interface Props {
  message: string;
  attemptReturned: boolean;
  quota: string;
  canRetry?: boolean;
}
defineProps<Props>();
defineEmits<{ retry: [] }>();
</script>
