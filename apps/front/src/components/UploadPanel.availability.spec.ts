import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import UploadPanel from './UploadPanel.vue';

describe('the preflight shown before choosing a CV', () => {
  it('disables file selection while keeping the example reachable', async () => {
    const html = await renderToString(createSSRApp(UploadPanel, {
      scanning: false, quota: '2 essais par jour', fileError: null,
      availabilityBlocked: true, availabilityMessage: 'Mise à disposition à 14:00, heure de Paris.'
    }));
    expect(html).toContain('14:00, heure de Paris');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Choisir un fichier<\/button>/);
    expect(html).toContain('href="#exemple"');
  });
});
