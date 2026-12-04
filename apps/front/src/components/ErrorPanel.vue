<template>
  <section class="inside status">
    <h1>L’analyse a échoué</h1>
    <p class="lede" role="alert">{{ message }}</p>
    <a class="secondary" href="#accueil">← Retour à l’accueil</a>
  </section>
</template>

<script setup lang="ts">
interface Props { message: string }
defineProps<Props>();
</script>
