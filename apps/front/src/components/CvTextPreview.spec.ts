// @vitest-environment vue-client-renderer
import { createRenderer, nextTick } from 'vue';
import { expect, it, vi } from 'vitest';
import CvTextPreview from './CvTextPreview.vue';

class TestNode {
  parent: TestNode | null = null;
  children: TestNode[] = [];
  props: Record<string, unknown> = {};
  text = '';
  selectionStart = 0;
  selectionEnd = 0;

  constructor(readonly tag: string) {}

  fire(handler: string) {
    const callback = this.props[handler] as ((event: { currentTarget: TestNode }) => void) | undefined;
    callback?.({ currentTarget: this });
  }
}

const renderer = createRenderer<TestNode, TestNode>({
  createElement: tag => new TestNode(tag),
  createText: () => new TestNode('#text'),
  createComment: () => new TestNode('#comment'),
  insert(node, parent, anchor) {
    parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, node);
    node.parent = parent;
  },
  remove(node) {
    const siblings = node.parent?.children;
    if (siblings) siblings.splice(siblings.indexOf(node), 1);
    node.parent = null;
  },
  parentNode: node => node.parent,
  nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
  setText: (node, text) => { node.text = text; },
  setElementText: (node, text) => { node.text = text; },
  patchProp: (node, prop, _previous, value) => { node.props[prop] = value; }
});

function mountPreview() {
  const root = new TestNode('#root');
  const onHide = vi.fn();
  const app = renderer.createApp(CvTextPreview, {
    markdown: 'Paris, Lyon',
    hiddenPassages: [],
    onHide
  });
  app.mount(root);
  const textarea = root.children.find(node => node.tag === 'textarea')!;
  const hide = root.children.find(node => node.tag === 'button')!;
  textarea.selectionEnd = 5;
  textarea.fire('onSelect');
  return { app, textarea, hide, onHide };
}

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
