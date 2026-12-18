<template>
  <label for="cv-visible-text">
    {{ hiddenPassages.length
      ? 'Restaurez les passages masqués pour pouvoir modifier le texte.'
      : 'Modifiez le texte ou sélectionnez un passage pour le masquer.' }}
  </label>
  <textarea
    id="cv-visible-text"
    ref="previewText"
    :value="markdown"
    :readonly="hiddenPassages.length > 0"
    rows="9"
    @input="edit"
    @select="readSelection"
    @selectionchange="readSelection"
    @click="readSelection"
    @keyup="readSelection"
  />

  <button type="button" class="secondary" :disabled="!selection" @click="hideSelection">
    Masquer la sélection
  </button>

  <p v-if="query.trim()" role="status">
    {{ related.length }} {{ related.length === 1 ? 'autre occurrence' : 'autres occurrences' }}
  </p>
  <ul v-if="related.length">
    <li v-for="item in related" :key="item.start">
      <p :id="'cv-context-' + item.start" class="context">{{ item.before }}<mark>{{ item.text }}</mark>{{ item.after }}</p>
      <button
        type="button"
        class="link"
        :aria-describedby="'cv-context-' + item.start"
        @click="hide(item)"
      >Masquer ce passage</button>
    </li>
  </ul>

  <details v-if="hiddenPassages.length">
    <summary>Passages masqués ({{ hiddenPassages.length }})</summary>
    <ul>
      <li v-for="passage in hiddenPassages" :key="passage.id">
        <p :id="'cv-hidden-' + passage.id" class="context">{{ passage.text }}</p>
        <button
          type="button"
          class="link"
          :aria-describedby="'cv-hidden-' + passage.id"
          @click="restore(passage.id)"
        >Restaurer</button>
      </li>
    </ul>
  </details>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { findRelatedOccurrences } from '../utils/cv-preview.js';
import type { HiddenPassage, TextRange } from '../utils/cv-preview.js';

interface Props {
  markdown: string;
  hiddenPassages: readonly HiddenPassage[];
}

const props = defineProps<Props>();
const emit = defineEmits<{ edit: [string]; hide: [TextRange]; restore: [number] }>();
const previewText = ref<HTMLTextAreaElement | null>(null);
const selection = ref<TextRange | null>(null);
const query = ref('');
const related = computed(() => findRelatedOccurrences(props.markdown, query.value, selection.value));

function edit(event: Event) {
  if (props.hiddenPassages.length) return;
  selection.value = null;
  query.value = '';
  emit('edit', (event.currentTarget as HTMLTextAreaElement).value);
}

function readSelection() {
  if (!previewText.value) return;
  const { selectionStart: start, selectionEnd: end } = previewText.value;
  selection.value = start === end ? null : { start, end };
  if (selection.value) query.value = props.markdown.slice(start, end);
}

function hide(range: TextRange) {
  selection.value = null;
  emit('hide', range);
}

function hideSelection() {
  readSelection();
  if (selection.value) hide(selection.value);
}

function restore(id: number) {
  selection.value = null;
  emit('restore', id);
}
</script>

<style scoped>
textarea, .context {
  color: var(--ink);
  font: 0.875rem/1.55 monospace;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
textarea {
  display: block;
  width: 100%;
  margin: 12px 0;
  padding: 12px;
  background: var(--zone);
  border: 1px solid var(--line);
  border-radius: 8px;
  resize: vertical;
}
ul { max-height: 16rem; overflow: auto; padding-left: 24px; }
.context { margin: 8px 0; }
mark { background: var(--soft); color: var(--ink); }
details, [role='status'] { margin-top: 12px; }
label, p, summary { font-size: 0.85rem; }
</style>
