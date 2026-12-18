<template>
  <header class="site-header">
    <div class="bar">
      <a class="brand" href="#accueil" aria-label="QJFit, accueil">
        <span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>QJFit
      </a>
      <nav aria-label="Navigation principale">
        <a href="#accueil" :aria-current="page === 'accueil' ? 'page' : undefined">Accueil</a>
        <a href="#exemple" :aria-current="page === 'exemple' ? 'page' : undefined">Exemple</a>
        <a v-if="analysisLink" :href="analysisLink" :aria-current="page === 'analysis' ? 'page' : undefined">
          Mon analyse
        </a>
      </nav>
      <button type="button" class="theme" :aria-pressed="dark" @click="toggleTheme">
        <span aria-hidden="true">{{ dark ? '☀' : '☾' }}</span><span>Thème sombre</span>
      </button>
    </div>
  </header>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';

interface Props {
  page: 'accueil' | 'exemple' | 'analysis' | 'saved-ranking';
  analysisLink: string | null;
}

defineProps<Props>();

const dark = ref(false);
let system: MediaQueryList | undefined;
let preference: 'light' | 'dark' | null = null;

function applyTheme() {
  dark.value = preference ? preference === 'dark' : (system?.matches ?? false);
  document.documentElement.dataset.theme = dark.value ? 'dark' : 'light';
}

function toggleTheme() {
  preference = dark.value ? 'light' : 'dark';
  applyTheme();
  try {
    localStorage.setItem('qjfit-theme', preference);
  } catch {
    // The chosen theme remains active during this visit.
  }
}

onMounted(() => {
  system = window.matchMedia('(prefers-color-scheme: dark)');
  try {
    const saved = localStorage.getItem('qjfit-theme');
    if (saved === 'light' || saved === 'dark') preference = saved;
  } catch {
    // The system preference still applies when browser storage is unavailable.
  }
  applyTheme();
  system.addEventListener('change', applyTheme);
});
onUnmounted(() => system?.removeEventListener('change', applyTheme));
</script>
