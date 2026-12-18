import { describe, expect, it } from 'vitest';
import { explainSalaryMinimum, formatPublishedSalary } from './published-salary.js';

const spaces = (value: string | null): string | null => value?.replace(/\s/gu, ' ') ?? null;

describe('published salary', () => {
  it.each([
    '40 000 à 47 000 € fixes par an',
    '42 000 € fixes par an + prime de 8 000 €',
    '500–700 € / jour',
    'Forfait de 2 000 €',
    'Estimation : 45 000 €/an',
  ])('preserves the published wording and unit: %s', (salaryLabel) => {
    expect(formatPublishedSalary({ salaryLabel: ` ${salaryLabel} ` })).toBe(salaryLabel);
  });

  it('formats the entire stored annual range when a legacy result lacks the source label', () => {
    expect(spaces(formatPublishedSalary({ salaryMin: 40000, salaryMax: 47000 })))
      .toBe('40 000 à 47 000 € brut/an');
    expect(spaces(formatPublishedSalary({ salaryMin: 45000, salaryMax: 45000 })))
      .toBe('45 000 € brut/an');
  });

  it('does not infer a salary or minimum from unknown, estimated, or daily pay labels', () => {
    expect(formatPublishedSalary({ salaryLabel: '  ' })).toBeNull();
    expect(explainSalaryMinimum({ salaryLabel: 'Estimation de 50 000 €' }, 45000)).toBeNull();
    expect(explainSalaryMinimum({ salaryLabel: '600 €/jour' }, 45000)).toBeNull();
  });

  it('compares the maximum fixed salary with the submitted threshold and includes equality', () => {
    const salary = { salaryMin: 40000, salaryMax: 47000 };
    expect(spaces(explainSalaryMinimum(salary, 45000))).toContain('minimum demandé de 45 000 €');
    expect(explainSalaryMinimum(salary, 47000)).not.toBeNull();
    expect(explainSalaryMinimum(salary, 50000)).toBeNull();
    expect(explainSalaryMinimum({ salaryLabel: '42 000 € fixes par an + prime de 8 000 €', salaryMax: 42000 }, 45000)).toBeNull();
  });
});
