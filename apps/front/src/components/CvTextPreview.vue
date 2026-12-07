<template>
  <label for="cv-visible-text">
    Select a passage to hide it from the text sent for analysis.
  </label>
  <textarea
    id="cv-visible-text"
    ref="previewText"
    :value="markdown"
    readonly
    rows="9"
    @select="readSelection"
    @selectionchange="readSelection"
    @click="readSelection"
    @keyup="readSelection"
  />

  <button type="button" class="btn btn-ghost" :disabled="!selection" @click="hideSelection">
    Hide selection
  </button>

  <p v-if="query.trim()" role="status">
    {{ related.length }} {{ related.length === 1 ? 'other occurrence' : 'other occurrences' }}
  </p>
  <ul v-if="related.length">
    <li v-for="item in related" :key="item.start">
      <p :id="'cv-context-' + item.start" class="context">{{ item.before }}<mark>{{ item.text }}</mark>{{ item.after }}</p>
      <button
        type="button"
        class="btn btn-ghost"
        :aria-describedby="'cv-context-' + item.start"
        @click="hide(item)"
      >Hide this passage</button>
    </li>
  </ul>

  <details v-if="hiddenPassages.length">
    <summary>Hidden passages ({{ hiddenPassages.length }})</summary>
    <ul>
      <li v-for="passage in hiddenPassages" :key="passage.id">
        <p :id="'cv-hidden-' + passage.id" class="context">{{ passage.text }}</p>
        <button
          type="button"
          class="btn btn-ghost"
          :aria-describedby="'cv-hidden-' + passage.id"
          @click="restore(passage.id)"
        >Restore</button>
      </li>
    </ul>
  </details>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { findRelatedOccurrences } from '../utils/cv-preview.js';
import type { HiddenPassage, TextRange } from '../utils/cv-preview.js';

const props = defineProps<{ markdown: string; hiddenPassages: readonly HiddenPassage[] }>();
const emit = defineEmits<{ hide: [TextRange]; restore: [number] }>();
const previewText = ref<HTMLTextAreaElement | null>(null);
const selection = ref<TextRange | null>(null);
const query = ref('');
const related = computed(() => findRelatedOccurrences(props.markdown, query.value, selection.value));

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
  color: var(--cream-text);
  font: 0.78rem/1.55 var(--font-mono);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
textarea {
  display: block;
  width: 100%;
  margin: var(--space-3) 0;
  padding: var(--space-3);
  background: var(--ink-800);
  border: 1px solid var(--ink-line);
  border-radius: 4px;
  resize: vertical;
}
ul { max-height: 16rem; overflow: auto; padding-left: var(--space-5); }
.context { margin: var(--space-2) 0; }
mark { background: var(--stamp-blue-bright); color: var(--ink-900); }
summary { cursor: pointer; margin-top: var(--space-3); }
.btn { padding: var(--space-2) var(--space-3); font-size: 0.78rem; }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
label, p, summary { font-size: 0.85rem; }
</style>
