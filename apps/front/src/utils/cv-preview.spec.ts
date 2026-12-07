import { expect, it } from 'vitest';
import { findRelatedOccurrences } from './cv-preview.js';

it('finds other case and whitespace variants with their original context', () => {
  const selected = 'Rue des Lilas (Lyon)';
  const variant = 'RUE   DES\nLILAS (lyon)';
  const markdown = `${selected}\nLivraison : ${variant} · étage 3`;

  expect(findRelatedOccurrences(markdown, selected, { start: 0, end: selected.length })).toEqual([{
    start: markdown.indexOf(variant),
    end: markdown.indexOf(variant) + variant.length,
    before: `${selected}\nLivraison : `,
    text: variant,
    after: ' · étage 3'
  }]);
});
