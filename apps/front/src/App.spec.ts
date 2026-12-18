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
  vi.stubGlobal('window', { location: { hash: flow.panel.value === 'error' ? '#erreur' : '#classement' } });
  return renderToString(createSSRApp(App));
}

describe('match outcomes shown to the visitor', () => {
  afterEach(() => {
    useMatchFlow().reset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the fictional ranking without making any requests', async () => {
    vi.stubGlobal('window', { location: { hash: '#exemple' } });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    const html = await renderToString(createSSRApp(App));

    expect(html).toContain('Exemple de classement');
    expect(html).toContain('Atelier Sillage');
    expect(html).toContain('Consulter le CV fictif');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('orders real cards by ranking score and shows their match scores', async () => {
    const [first, second] = evaluatedOffers(2);
    const html = await renderMatch({
      id: ticketId,
      status: 'completed',
      createdAt,
      results: [
        { ...first!, score: 91, rankingScore: 80 },
        { ...second!, score: 87, rankingScore: 82 }
      ]
    });

    expect(html).toMatch(/87<small>\/100<\/small>.*Offre 1.*91<small>\/100<\/small>.*Offre 0/s);
  });

  it('renders the real publication date and labels collection dates for older offers', async () => {
    const [first, second] = evaluatedOffers(2);
    const publishedAt = '2026-07-20T23:30:00.000Z';
    const html = await renderMatch({
      id: ticketId,
      status: 'completed',
      createdAt,
      results: [{ ...first!, job: { ...first!.job, publishedAt } }, second!]
    });

    expect(html).toContain(`<time datetime="${publishedAt}">21 juillet 2026</time>`);
    expect(html).toContain('Collectée');
  });

  it('invites the visitor to review the CV when no offers were sent and shows the preserved quota', async () => {
    const html = await renderMatch({
      id: ticketId,
      status: 'completed',
      createdAt,
      results: [],
      report: { eligible: 0, sent: 0, evaluated: 0 },
      remaining: 2
    });

    expect(html).toContain('Aucune offre envoyée');
    expect(html).toContain('Vérifiez le poste et la mobilité');
    expect(html).toContain('Votre essai est conservé.');
    expect(html).toContain('Revenir au dépôt du CV');
    expect(html).toContain('2 essais disponibles');
    expect(html).not.toContain('Trier par');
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
    expect(html).toContain('2 essais disponibles');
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
    expect(html.match(/<details class="offer"/g)).toHaveLength(report.evaluated);
    expect(html).toContain('1 essai disponible');
  });
});

it('shows the redaction controls and keeps hidden text outside the analysis textarea', async () => {
  const flow = useMatchFlow();
  vi.spyOn(matchApi, 'fetchCvPreview').mockResolvedValueOnce({
    kind: 'ok', markdown: 'Ingénieure\nAdresse : Lyon'
  });
  try {
    flow.selectFile(new File(['%PDF-1.4 fake CV'], 'cv.pdf', { type: 'application/pdf' }));
    await flow.togglePreview();
    flow.hidePreviewPassage({ start: 10, end: 25 });

    vi.stubGlobal('window', { location: { hash: '#preparer' } });
    const html = await renderToString(createSSRApp(App));
    expect(html).toMatch(/<textarea[^>]*>Ingénieure<\/textarea>/);
    expect(html).toContain('Masquer la sélection');
    expect(html).toContain('Passages masqués (1)');
    expect(html).toContain('Restaurer');
  } finally {
    flow.reset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
