<template>
  <section class="inside status" aria-busy="true">
    <h1>Comparaison en cours…</h1>
    <p class="lede" role="status">Les missions et les compétences demandées sont comparées à votre CV.</p>
    <p v-if="slow" class="hint" role="status">L’analyse prend plus de temps que prévu. On continue de suivre la même demande.</p>
    <a class="secondary" href="#accueil">← Retour à l’accueil</a>
  </section>
</template>

<script setup lang="ts">
defineProps<{ slow?: boolean }>();
</script>
