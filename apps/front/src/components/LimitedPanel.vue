<template>
  <section class="inside status">
    <h1>Quota quotidien atteint</h1>
    <p class="lede">Vos essais seront à nouveau disponibles {{ resetTime }} ({{ label }}).</p>
    <div class="row end">
      <a class="secondary" href="#accueil">← Retour à l’accueil</a>
      <a class="link" href="#exemple">Voir un exemple de classement →</a>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import { useCountdown } from '../composables/useCountdown.js';

interface Props { resetAt: Date }
const props = defineProps<Props>();
const { label, start } = useCountdown('fr');
watch(() => props.resetAt, start, { immediate: true });
const formatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const resetTime = computed(() => `le ${formatter.format(props.resetAt)}`);
</script>
