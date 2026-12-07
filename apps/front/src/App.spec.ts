import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import { useMatchFlow } from './composables/useMatchFlow.js';
import type { ApiMatchTicket, ApiScoredJob } from './types/match-api.js';
import * as matchApi from './utils/match-api-client.js';

const ticketId = 'match-1';
const createdAt = '2026-07-24T10:00:00.000Z';

function evaluatedOffers(count: number): readonly ApiScoredJob[] {
  return Array.from({ length: count }, (_, index) => ({
    job: {
      id: `job-${index}`,
      title: `Offre ${index}`,
      company: 'Acme',
      location: 'Paris',
      contractType: 'CDI',
      remotePolicy: 'Full',
      description: 'Full description',
      url: `https://example.com/${index}`,
      source: 'france-travail',
      sourceJobId: null,
      dedupKey: `key-${index}`,
      fetchedAt: createdAt
    },
    score: 88,
    summary: 'Great match',
    matchReasons: [],
    missingSkills: [],
    seniorityFit: 'good',
    redFlags: [],
    rankingScore: 80
  }));
}

async function renderMatch(ticket: ApiMatchTicket): Promise<string> {
  vi.spyOn(matchApi, 'submitCvMatch').mockResolvedValueOnce({
    kind: 'accepted',
    response: { ticketId, remaining: 1 }
  });
  vi.spyOn(matchApi, 'fetchMatchTicket').mockResolvedValueOnce({ kind: 'ok', ticket });
  const flow = useMatchFlow();
  flow.selectFile(new File(['%PDF-1.4 fake CV'], 'cv.pdf', { type: 'application/pdf' }));
  await flow.runCheck();
  return renderToString(createSSRApp(App));
}

describe('match outcomes shown to the visitor', () => {
  afterEach(() => {
    useMatchFlow().reset();
    vi.restoreAllMocks();
  });

  it('invites the visitor to adjust the criteria when no offers were sent and shows the preserved quota', async () => {
    const html = await renderMatch({
      id: ticketId,
      status: 'completed',
      createdAt,
      results: [],
      report: { eligible: 0, sent: 0, evaluated: 0 },
      remaining: 2
    });

    expect(html).toContain('Aucune offre envoyée');
    expect(html).toContain('Ajustez vos critères');
    expect(html).toContain('Votre essai est conservé.');
    expect(html).toContain('Revenir au dépôt du CV');
    expect(html).toContain('2 CHECKS LEFT TODAY');
    expect(html).not.toContain('Sort results');
  });

  it('displays the provider outage and the restored quota when no evaluation was usable', async () => {
    const html = await renderMatch({
      id: ticketId,
      status: 'failed',
      createdAt,
      error: 'The scoring provider is unavailable. Please try again.',
      remaining: 2
    });

    expect(html).toContain('The scoring provider is unavailable.');
    expect(html).toContain('Votre essai vous a été rendu.');
    expect(html).toContain('2 CHECKS LEFT TODAY');
  });

  it.each([
    {
      report: { eligible: 12, sent: 10, evaluated: 8 },
      reportLines: ['8 offres évaluées sur 10', '10 offres envoyées sur 12 admissibles']
    },
    {
      report: { eligible: 80, sent: 50, evaluated: 50 },
      reportLines: ['50 offres analysées sur 80 admissibles']
    }
  ])('shows $report.evaluated ranked offers and the report for $report.eligible eligible offers', async ({
    report, reportLines
  }) => {
    const html = await renderMatch({
      id: ticketId,
      status: 'completed',
      createdAt,
      results: evaluatedOffers(report.evaluated),
      report
    });

    for (const line of reportLines) {
      expect(html).toContain(line);
    }
    expect(html.match(/<article\b/g)).toHaveLength(report.evaluated);
    expect(html).toContain('1 CHECK LEFT TODAY');
  });
});

it('shows the editable preview controls and keeps hidden text outside the analysis text', async () => {
  const flow = useMatchFlow();
  vi.spyOn(matchApi, 'fetchCvPreview').mockResolvedValueOnce({
    kind: 'ok', markdown: 'Ingénieure\nAdresse : Lyon'
  });
  try {
    flow.selectFile(new File(['%PDF-1.4 fake CV'], 'cv.pdf', { type: 'application/pdf' }));
    await flow.togglePreview();
    flow.hidePreviewPassage({ start: 10, end: 25 });

    const html = await renderToString(createSSRApp(App));
    expect(html).toMatch(/<textarea[^>]*>Ingénieure<\/textarea>/);
    expect(html).toContain('Hide selection');
    expect(html).toContain('Hidden passages (1)');
    expect(html).toContain('Restore');
  } finally {
    flow.reset();
    vi.restoreAllMocks();
  }
});
