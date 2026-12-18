export interface PublishedSalary {
  readonly salaryLabel?: string | null;
  readonly salaryMin?: number | null;
  readonly salaryMax?: number | null;
}

const euros = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

function positiveAnnualAmount(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Preserve the published label and its unit. Only use numeric fallback for legacy results. */
export function formatPublishedSalary(salary: PublishedSalary): string | null {
  const announced = salary.salaryLabel?.trim();
  if (announced) return announced;

  const { salaryMin, salaryMax } = salary;
  if (!positiveAnnualAmount(salaryMin) || !positiveAnnualAmount(salaryMax) || salaryMin > salaryMax) {
    return null;
  }
  return salaryMin === salaryMax
    ? `${euros.format(salaryMax)} € brut/an`
    : `${euros.format(salaryMin)} à ${euros.format(salaryMax)} € brut/an`;
}

/** Explain eligibility using the submitted fixed annual minimum, not a model's assessment. */
export function explainSalaryMinimum(salary: PublishedSalary, minimum: number | null | undefined): string | null {
  const { salaryMax } = salary;
  if (typeof minimum !== 'number' || !Number.isSafeInteger(minimum) || minimum < 0 || !positiveAnnualAmount(salaryMax) || salaryMax < minimum) {
    return null;
  }

  return `La borne haute du salaire fixe (${euros.format(salaryMax)} € brut/an) atteint le minimum demandé de ${euros.format(minimum)} €.`;
}
