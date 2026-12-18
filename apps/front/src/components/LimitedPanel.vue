<template>
  <section class="inside status">
    <h1>Quota quotidien atteint</h1>
    <p class="lede">Vos essais seront à nouveau disponibles {{ resetTime }} ({{ countdown }}).</p>
    <div class="row end">
      <a class="secondary" href="#accueil">← Retour à l’accueil</a>
      <a class="link" href="#exemple">Voir un exemple de classement →</a>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';

interface Props {
  resetAt: Date;
  countdown: string;
}
const props = defineProps<Props>();
const formatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const resetTime = computed(() => `le ${formatter.format(props.resetAt)}`);
</script>
