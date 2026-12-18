// @vitest-environment vue-client-renderer
import { expect, it, vi } from 'vitest';
import PreparationPanel from './PreparationPanel.vue';
import { renderer, TestNode } from '../../test/vue-client-renderer.js';

it.each([
  { state: 'pending preview', loading: true, markdown: null, error: null, canSubmit: false },
  { state: 'blank reviewed text', loading: false, markdown: ' \n', error: null, canSubmit: false },
  { state: 'reviewed text', loading: false, markdown: 'Développeuse backend', error: null, canSubmit: true }
])('gates form submission for $state', ({ loading, markdown, error, canSubmit }) => {
  const root = new TestNode('#root');
  const onSubmit = vi.fn();
  const app = renderer.createApp(PreparationPanel, {
    filename: 'cv.pdf', loading, markdown, error, hiddenPassages: [], onSubmit
  });
  app.mount(root);
  try {
    const submit = root.find(node => node.props.type === 'submit')!;
    expect(submit.props.disabled).toBe(!canSubmit);
    root.find(node => node.tag === 'form')!.fire('onSubmit');
    expect(onSubmit).toHaveBeenCalledTimes(canSubmit ? 1 : 0);
  } finally {
    app.unmount();
  }
});

it('offers retry and explicit file submission after a failed preview', () => {
  const root = new TestNode('#root');
  const onSubmit = vi.fn();
  const onRetry = vi.fn();
  const app = renderer.createApp(PreparationPanel, {
    filename: 'cv.pdf', loading: false, markdown: null, error: 'Preview unavailable',
    hiddenPassages: [], onSubmit, onRetry
  });
  app.mount(root);
  try {
    const alert = root.find(node => node.props.role === 'alert')!;
    alert.find(node => node.tag === 'button')!.fire('onClick');
    expect(onRetry).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    const fallback = root.find(node => node.tag === 'button' && node.props.class === 'secondary')!;
    fallback.fire('onClick');
    expect(onSubmit).toHaveBeenCalledOnce();
  } finally {
    app.unmount();
  }
});
