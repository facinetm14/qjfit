import { createRenderer } from 'vue';

export class TestNode {
  parent: TestNode | null = null;
  children: TestNode[] = [];
  props: Record<string, unknown> = {};
  text = '';
  selectionStart = 0;
  selectionEnd = 0;
  value = '';

  constructor(readonly tag: string) {}

  find(predicate: (node: TestNode) => boolean): TestNode | undefined {
    if (predicate(this)) return this;
    for (const child of this.children) {
      const match = child.find(predicate);
      if (match) return match;
    }
  }

  fire(handler: string) {
    const callback = this.props[handler] as ((event: { currentTarget: TestNode; preventDefault(): void }) => void) | undefined;
    callback?.({ currentTarget: this, preventDefault() {} });
  }
}

export const renderer = createRenderer<TestNode, TestNode>({
  createElement: tag => new TestNode(tag),
  createText(text) {
    const node = new TestNode('#text');
    node.text = text;
    return node;
  },
  createComment: () => new TestNode('#comment'),
  insert(node, parent, anchor) {
    if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1);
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
