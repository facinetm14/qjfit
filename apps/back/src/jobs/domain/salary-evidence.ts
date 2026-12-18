import { createHash } from "node:crypto";

import type { SalaryOrigin } from "@shared/domain/salary-origin.js";

export interface SalaryEvidence {
  readonly origin: SalaryOrigin;
  readonly sourceKey: string | null;
  readonly label: string | null;
  readonly min: number | null;
  readonly max: number | null;
}

function hasValidFixedRange(evidence: SalaryEvidence): boolean {
  const { min, max } = evidence;
  return min !== null && max !== null && Number.isSafeInteger(min) &&
    Number.isSafeInteger(max) && min > 0 && max >= min && max <= 999_999_999;
}

function priority(evidence: SalaryEvidence): number {
  const fixed = hasValidFixedRange(evidence);
  if (!fixed && !evidence.label) return 0;
  if (evidence.origin === "employer") return 4;
  if (fixed) return evidence.origin === "platform" ? 3 : 2;
  return 1;
}

// A changed label from the same authoritative publisher is new evidence, even
// when that publisher explicitly replaces a fixed range with "négociable".
// No observed label or valid bounds means omission, not a withdrawal.
export function selectSalaryEvidence(current: SalaryEvidence, observed: SalaryEvidence): SalaryEvidence {
  const candidate = hasValidFixedRange(observed) ? observed : { ...observed, min: null, max: null };
  const incomingPriority = priority(candidate);
  if (!incomingPriority) return current;

  if (current.sourceKey && current.sourceKey === candidate.sourceKey && current.origin === candidate.origin) {
    return candidate;
  }

  const storedPriority = priority(current);
  if (incomingPriority !== storedPriority) return incomingPriority > storedPriority ? candidate : current;

  // With equally authoritative publishers, avoid order-dependent selections
  // or using the largest number as a proxy for reliability.
  if (!current.sourceKey || (candidate.sourceKey && candidate.sourceKey < current.sourceKey)) return candidate;
  return current;
}

// A replay, a change to the wording, or a more authoritative source with the
// same fixed range must not make an already evaluated offer eligible again.
export function jobConditionsVersion(
  job: { readonly contractType: string; readonly remotePolicy: string; readonly salaryMin?: number | null; readonly salaryMax?: number | null },
): string {
  return createHash("sha256").update(JSON.stringify([
    job.contractType, job.remotePolicy, job.salaryMin ?? null, job.salaryMax ?? null,
  ])).digest("hex");
}
