// @vitest-environment vue-client-renderer
import { nextTick } from 'vue';
import { expect, it, vi } from 'vitest';
import { renderer, TestNode } from '../test/vue-client-renderer.js';
import App from './App.vue';
import { useMatchFlow } from './composables/useMatchFlow.js';
import * as matchApi from './utils/match-api-client.js';

function descendants(node: TestNode): TestNode[] {
  return node.children.flatMap((child) => [child, ...descendants(child)]);
}

it('shows each verified CV excerpt beside its skill and level when the offer detail opens', async () => {
  const root = new TestNode('#root');
  const app = renderer.createApp(App);
  const flow = useMatchFlow();
  const createdAt = new Date().toISOString();
  const evidence = [
    { skill: 'Python', level: 'Advanced', excerpt: 'Maintained 12 Python services.\nLed code reviews.' },
    { skill: 'SQL', level: 'Intermediate', excerpt: 'Optimized quarterly reporting queries.' }
  ];
  const ticket = {
    id: 'ticket-1', status: 'completed' as const, createdAt,
    skillEvidenceByJob: { 'job-1': evidence },
    results: [{
      job: {
        id: 'job-1', title: 'Backend Engineer', company: 'Acme', location: 'Paris', contractType: 'CDI' as const,
        remotePolicy: 'Hybrid' as const, description: 'Offer description', url: 'https://example.com/job',
        source: 'france-travail', sourceJobId: null, dedupKey: 'key-1', fetchedAt: createdAt
      },
      score: 88, summary: 'Experience aligns with the role.', matchReasons: ['Python', 'SQL'],
      missingSkills: [], seniorityFit: 'good', redFlags: [], rankingScore: 88
    }]
  };
  vi.spyOn(matchApi, 'submitCvMatch').mockResolvedValueOnce({
    kind: 'accepted', response: { ticketId: ticket.id, remaining: 1 }
  });
  vi.spyOn(matchApi, 'fetchMatchTicket').mockResolvedValueOnce({ kind: 'ok', ticket });
  try {
    flow.selectFile(new File(['%PDF-1.4 fake CV'], 'cv.pdf', { type: 'application/pdf' }));
    await flow.runCheck();
    app.mount(root);

    expect(descendants(root).filter((node) => node.tag === 'blockquote')).toHaveLength(0);
    const toggle = descendants(root).find((node) => node.tag === 'button' && node.text.includes('Full brief'));
    expect(toggle).toBeDefined();
    toggle?.fire('onClick');
    await nextTick();

    const quotes = descendants(root).filter((node) => node.tag === 'blockquote');
    expect(quotes.map((node) => node.text)).toEqual(evidence.map(({ excerpt }) => excerpt));
    expect(quotes.map((node) => node.parent?.parent?.children.find((child) => child.tag === 'dt')?.text))
      .toEqual(['Python · Advanced', 'SQL · Intermediate']);
  } finally {
    app.unmount();
    flow.reset();
    vi.restoreAllMocks();
  }
});
