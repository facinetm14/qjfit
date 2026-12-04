<template>
  <footer class="site-footer">
    <span>QJFit · Correspondance d’offres d’emploi</span>
    <span v-if="example">Données fictives</span>
    <span v-else>Sans compte</span>
  </footer>
</template>

<script setup lang="ts">
interface Props { example: boolean }
defineProps<Props>();
</script>
