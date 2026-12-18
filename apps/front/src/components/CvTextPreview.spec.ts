// @vitest-environment vue-client-renderer
import { nextTick } from 'vue';
import { expect, it, vi } from 'vitest';
import CvTextPreview from './CvTextPreview.vue';
import { renderer, TestNode } from '../../test/vue-client-renderer.js';
import type { HiddenPassage } from '../utils/cv-preview.js';

function mountPreview(hiddenPassages: readonly HiddenPassage[] = []) {
  const root = new TestNode('#root');
  const onHide = vi.fn();
  const onEdit = vi.fn();
  const app = renderer.createApp(CvTextPreview, {
    markdown: 'Paris, Lyon',
    hiddenPassages,
    onHide,
    onEdit
  });
  app.mount(root);
  const textarea = root.children.find(node => node.tag === 'textarea')!;
  const hide = root.children.find(node => node.tag === 'button')!;
  textarea.selectionEnd = 5;
  textarea.fire('onSelect');
  return { app, textarea, hide, onHide, onEdit };
}

it('emits the edited CV text from the textarea', () => {
  const { app, textarea, onEdit } = mountPreview();
  try {
    textarea.value = 'Lyon, France';
    textarea.fire('onInput');
    expect(onEdit).toHaveBeenCalledExactlyOnceWith('Lyon, France');
  } finally {
    app.unmount();
  }
});

it('makes the textarea read-only while hidden passages can be restored', () => {
  const { app, textarea, onEdit } = mountPreview([
    { id: 12, text: 'Paris', ranges: [{ start: 12, end: 17 }] }
  ]);
  try {
    expect(textarea.props.readonly).toBe(true);
    textarea.fire('onInput');
    expect(onEdit).not.toHaveBeenCalled();
  } finally {
    app.unmount();
  }
});

it.each(['onClick', 'onKeyup', 'onSelectionchange'])('disables Hide selection when %s collapses the selection', async (handler) => {
  const { app, textarea, hide } = mountPreview();
  try {
    await nextTick();
    expect(hide.props.disabled).toBe(false);

    textarea.selectionStart = textarea.selectionEnd = 5;
    textarea.fire(handler);
    await nextTick();

    expect(hide.props.disabled).toBe(true);
  } finally {
    app.unmount();
  }
});

it.each([
  { start: 5, end: 5, label: 'ignores a collapsed live range' },
  { start: 7, end: 11, label: 'hides the current live range' }
])('$label when Hide selection is activated before a selection event', async ({ start, end }) => {
  const { app, textarea, hide, onHide } = mountPreview();
  try {
    await nextTick();
    expect(hide.props.disabled).toBe(false);

    textarea.selectionStart = start;
    textarea.selectionEnd = end;
    hide.fire('onClick');

    if (start === end) {
      expect(onHide).not.toHaveBeenCalled();
    } else {
      expect(onHide).toHaveBeenCalledExactlyOnceWith({ start, end });
    }
  } finally {
    app.unmount();
  }
});
