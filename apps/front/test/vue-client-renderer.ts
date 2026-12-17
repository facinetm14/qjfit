import { createRenderer } from 'vue';

export class TestNode {
  parent: TestNode | null = null;
  children: TestNode[] = [];
  props: Record<string, unknown> = {};
  text = '';
  selectionStart = 0;
  selectionEnd = 0;

  constructor(readonly tag: string) {}

  get options() {
    return this.children;
  }

  addEventListener(type: string, callback: EventListener) {
    this.props[type] = callback;
  }

  fire(handler: string) {
    const callback = this.props[handler] as ((event: { currentTarget: TestNode }) => void) | undefined;
    callback?.({ currentTarget: this });
  }
}

function insert(node: TestNode, parent: TestNode, anchor?: TestNode | null) {
  parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, node);
  node.parent = parent;
}

export const renderer = createRenderer<TestNode, TestNode>({
  createElement: tag => new TestNode(tag),
  createText(text) {
    const node = new TestNode('#text');
    node.text = text;
    return node;
  },
  createComment: () => new TestNode('#comment'),
  insert,
  insertStaticContent(html, parent, anchor) {
    const node = new TestNode('#static');
    node.text = html;
    insert(node, parent, anchor);
    return [node, node];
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
