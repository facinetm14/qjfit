import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.join(process.env.BROWSER_QA_TOOLS, 'package.json'));
const { chromium } = require('playwright');
const origin = 'http://127.0.0.1:4173';
const markdown = '# Profil fictif\nIngénieure backend\nExpérience : TypeScript et PostgreSQL.';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  let sourcesConfigured = false;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/scoring/availability') return route.fulfill({ json: { status: sourcesConfigured ? 'available' : 'source-unavailable', enforced: false, jobSourcesConfigured: sourcesConfigured } });
    if (url.pathname === '/api/match/preview') return route.fulfill({ json: { markdown, targetRole: 'Ingénieure backend' } });
    if (url.pathname === '/api/match/ranking-context') return route.fulfill({ status: 404 });
    if (url.pathname === '/api/match' && route.request().method() === 'POST') return route.fulfill({ status: 422, json: { error: 'Fin du scénario de test' } });
    if (url.pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.goto(origin);
  assert.equal(await page.getByText('des offres France Travail', { exact: false }).count(), 0);
  assert.equal(await page.getByText('Un CV, des offres d’emploi et un classement', { exact: false }).count(), 1);
  await page.getByText('Aucune source d’offres disponible', { exact: false }).waitFor();
  assert.equal(await page.locator('input[type=file]:not([disabled])').count(), 0);
  sourcesConfigured = true;
  await page.reload();
  const cvInput = page.locator('input[type=file]:not([disabled])');
  await cvInput.waitFor({ state: 'attached' });
  await cvInput.setInputFiles({
    name: 'cv-fictif.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% Synthetic upload fixture\n%%EOF'),
  });
  const role = page.getByRole('textbox', { name: 'Poste recherché', exact: true });
  await role.waitFor();
  assert.equal(await role.inputValue(), 'Ingénieure backend', 'The role in the preview must prefill the field');
  await role.fill('Ingénieure data');
  const submission = page.waitForRequest(req => req.method() === 'POST' && req.url() === origin + '/api/match');
  await page.getByRole('button', { name: /Lancer l’analyse/ }).click();
  const request = await submission;
  const form = await new Request(request.url(), { method: 'POST', headers: request.headers(), body: request.postDataBuffer() }).formData();
  assert.equal(form.get('targetRole'), 'Ingénieure data', 'Send the role corrected by the visitor, not the detected role');
  assert.equal(form.get('cvMarkdown')?.replace(/\r\n/g, '\n'), markdown, 'The same fictional CV must be sent');
  console.log('Browser QA: detected role prefilled; corrected role and reviewed CV submitted.');
} finally {
  await browser.close();
}
