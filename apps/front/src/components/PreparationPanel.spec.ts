// @vitest-environment vue-client-renderer
import { expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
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
    expect(fallback.props.type).toBe('submit');
    root.find(node => node.tag === 'form')!.fire('onSubmit');
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({});
  } finally {
    app.unmount();
  }
});

it('prefills the detected role, allows clearing, and submits corrections', async () => {
  const root = new TestNode('#root');
  const onSubmit = vi.fn();
  const app = renderer.createApp(PreparationPanel, {
    filename: 'cv.pdf', loading: false, markdown: 'CV revu', error: null,
    detectedRole: 'Développeuse backend', hiddenPassages: [], onSubmit
  });
  app.mount(root);
  try {
    const form = root.find(node => node.tag === 'form')!;
    const roleInput = root.find(node => node.props.name === 'targetRole')!;
    expect(roleInput.props.value).toBe('Développeuse backend');
    const roleHelpId = roleInput.props['aria-describedby'];
    expect(roleHelpId).toBeTruthy();
    const roleHelp = root.find(node => node.props.id === roleHelpId);
    expect(roleHelp?.text).toBe('Si ce champ est vide, le poste est détecté à partir du CV analysé.');
    form.fire('onSubmit');
    expect(onSubmit).toHaveBeenLastCalledWith({ targetRole: 'Développeuse backend' });

    roleInput.value = '';
    roleInput.fire('onInput');
    await nextTick();
    expect(roleInput.props.value).toBe('');
    form.fire('onSubmit');
    expect(onSubmit).toHaveBeenLastCalledWith({});

    for (const [name, value] of [
      ['targetRole', ' Data Engineer '], ['publishedWithinHours', '48'], ['remotePolicy', 'Full'], ['minimumSalary', '45000']
    ]) {
      const field = root.find(node => node.props.name === name)!;
      field.value = value!;
      field.fire(field.tag === 'select' ? 'onChange' : 'onInput');
      await nextTick();
    }

    form.fire('onSubmit');
    expect(onSubmit).toHaveBeenLastCalledWith({
      targetRole: 'Data Engineer', publishedWithinHours: '48', remotePolicy: 'Full', minimumSalary: 45000
    });
  } finally {
    app.unmount();
  }
});

it('disables submission but still allows choosing another CV during replacement', async () => {
  const root = new TestNode('#root');
  const onReplace = vi.fn();
  const onSubmit = vi.fn();
  const app = renderer.createApp(PreparationPanel, {
    filename: 'A.pdf', loading: true, replacing: true, markdown: 'Texte anonymisé de A',
    error: null, hiddenPassages: [], onReplace, onSubmit
  });
  const doc = new File(['C'], 'C.pdf', { type: 'application/pdf' });
  app.mount(root);
  try {
    expect(root.find(node => node.props.type === 'submit')?.props.disabled).toBe(true);
    root.find(node => node.tag === 'form')!.fire('onSubmit');
    expect(onSubmit).not.toHaveBeenCalled();
    const input = root.find(node => node.props.type === 'file')!;
    Object.assign(input, { files: [doc] });
    input.fire('onChange');
    expect(onReplace).toHaveBeenCalledExactlyOnceWith(doc);
    expect(input.value).toBe('');
  } finally {
    app.unmount();
  }
});

it('clears selection and occurrence search when a different accepted CV has the same name and text', async () => {
  const root = new TestNode('#root');
  const revision = ref(1);
  const onHide = vi.fn();
  const app = renderer.createApp(defineComponent({
    setup: () => () => {
      const props = {
        filename: 'cv.pdf',
        cvRevision: revision.value,
        loading: false,
        markdown: 'Paris, Lyon, Paris',
        error: null,
        hiddenPassages: [],
        onHide
      };
      return h(PreparationPanel, props);
    }
  }));
  app.mount(root);
  try {
    const textarea = root.find(node => node.tag === 'textarea')!;
    textarea.selectionEnd = 5;
    textarea.fire('onSelect');
    await nextTick();
    const hide = () => root.find(node => node.tag === 'button' && node.props.class === 'secondary')!;
    expect(hide().props.disabled).toBe(false);
    const occurrenceStatus = () => root.find(node => node.props.role === 'status');
    expect(occurrenceStatus()).toBeDefined();

    revision.value = 2;
    await nextTick();

    expect(hide().props.disabled).toBe(true);
    expect(occurrenceStatus()).toBeUndefined();
    hide().fire('onClick');
    expect(onHide).not.toHaveBeenCalled();
  } finally {
    app.unmount();
  }
});
