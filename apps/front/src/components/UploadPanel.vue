<template>
  <section class="banner" aria-labelledby="home-title">
    <div>
      <h1 id="home-title">Trouvez votre<br>prochain poste.</h1>
      <p>Un CV, des offres France Travail et un classement qui explique chaque correspondance.</p>
    </div>
    <svg class="routes" viewBox="0 0 450 210" role="img" aria-label="Un CV mène à trois offres classées par correspondance">
      <g fill="none" stroke-width="9">
        <path stroke="#bfa9f3" d="M22 106h75q19 0 38-20l44-44q12-12 30-12h178" />
        <path stroke="#ffc2ab" d="M22 106h365" />
        <path stroke="#e8f390" d="M22 106h97q18 0 34 16l43 44q13 13 32 13h159" />
      </g>
      <g stroke="#31253e" stroke-width="5">
        <circle cx="34" cy="106" r="15" fill="white" />
        <circle cx="384" cy="30" r="10" fill="#bfa9f3" />
        <circle cx="384" cy="106" r="10" fill="#ffc2ab" />
        <circle cx="384" cy="179" r="10" fill="#e8f390" />
      </g>
      <g fill="#fff" font-family="Arial, sans-serif" font-weight="700" font-size="16">
        <text x="21" y="146">CV</text><text x="405" y="36">92</text>
        <text x="405" y="112">84</text><text x="405" y="185">68</text>
      </g>
    </svg>
  </section>

  <section class="start">
    <div class="upload">
      <template v-if="scanning">
        <h2>Analyse en cours</h2>
        <a class="link" href="#analyse">Suivre mon analyse →</a>
      </template>
      <template v-else>
        <div class="row">
          <h2>Déposer mon CV</h2>
          <span class="quota">{{ quota }}</span>
        </div>
        <p v-if="availabilityMessage" class="hint" role="status">{{ availabilityMessage }}</p>
        <button v-if="availabilityBlocked && availabilityMessage" type="button" class="secondary"
          :disabled="availabilityChecking" @click="emit('refreshAvailability')">Vérifier la disponibilité</button>
        <div class="zone" :class="{ drop: dragging }"
          @dragover.prevent="dragging = !props.availabilityBlocked" @dragleave="dragging = false" @drop.prevent="dropFile">
          <div class="upload-icon" aria-hidden="true">↑</div>
          <div><b>Glissez votre CV ici</b><p class="meta">PDF ou DOCX · 5 Mo maximum</p></div>
          <button type="button" class="primary" :disabled="availabilityBlocked" @click="fileInput?.click()">Choisir un fichier</button>
        </div>
        <input ref="fileInput" hidden type="file" accept=".pdf,.docx" :disabled="availabilityBlocked" @change="pickFile">
        <p v-if="fileError" class="err" role="alert">{{ fileError }}</p>
        <a class="link" href="#exemple">Voir un exemple de classement →</a>
        <p class="privacy-note">
          QJFit traite votre CV en mémoire. Le fournisseur de notation reçoit le texte anonymisé et le contexte extrait du CV.
        </p>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue';

interface Props {
  scanning: boolean;
  quota: string;
  fileError: string | null;
  availabilityMessage?: string | null;
  availabilityBlocked?: boolean;
  availabilityChecking?: boolean;
}

const props = defineProps<Props>();
const emit = defineEmits<{ files: [files: FileList]; refreshAvailability: [] }>();
const fileInput = ref<HTMLInputElement | null>(null);
const dragging = ref(false);

function pickFile(event: Event) {
  const input = event.target as HTMLInputElement;
  if (!props.availabilityBlocked && input.files?.length) emit('files', input.files);
  input.value = '';
}

function dropFile(event: DragEvent) {
  dragging.value = false;
  const files = event.dataTransfer?.files;
  if (!props.availabilityBlocked && files?.length) emit('files', files);
}
</script>
