import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_RANKING } from '../data/example-ranking.js';
import ResultsPanel from './ResultsPanel.vue';

const lowScoreMessage = 'Aucune des offres analysées n’atteint 50/100 pour votre CV.';

function renderResults(scores: readonly number[]) {
  const jobs = EXAMPLE_RANKING.slice(0, scores.length).map((job, index) => ({
    ...job,
    score: scores[index]!
  }));
  return renderToString(createSSRApp(ResultsPanel, { jobs, example: false }));
}

describe('ResultsPanel matching threshold', () => {
  it('keeps low-scoring offers and explains when no offer reaches 50', async () => {
    const html = await renderResults([49, 37]);
    expect(html).toContain(lowScoreMessage);
    expect(html).toContain('Atelier Sillage');
    expect(html).toContain('Maison Rivage');
  });

  it('does not show the message when the maximum equals 50', async () => {
    const html = await renderResults([50, 37]);
    expect(html).not.toContain(lowScoreMessage);
    expect(html).toContain('Atelier Sillage');
  });

  it('does not mislabel an empty ranking as offers below 50', async () => {
    const html = await renderResults([]);
    expect(html).not.toContain(lowScoreMessage);
    expect(html).toContain('Aucune offre envoyée');
  });

  it('offers both publication and collection controls in the current ranking', async () => {
    const html = await renderResults([90]);
    expect(html).toContain('Période de collecte');
    expect(html).toContain('Période de publication');
    expect(html).toContain('<option value="date">Date de collecte</option>');
    expect(html).toContain('<option value="publication">Date de publication</option>');
  });
});
