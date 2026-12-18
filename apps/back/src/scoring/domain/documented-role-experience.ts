export type ExperienceKind = "employment" | "apprenticeship" | "personal-project" | "unknown";
export type RoleRelation = "direct" | "adjacent" | "unrelated" | "unknown";

/**
 * Upstream extraction supplies the explicit role/title or duty quote and the
 * explicit period quote from the same CV entry. A matching substring alone is
 * not proof that an upstream role classification is correct.
 */
export interface CvExperienceEvidence {
  readonly kind: ExperienceKind;
  readonly relation: RoleRelation;
  readonly entryQuote: string;
  readonly roleQuote: string;
  readonly periodQuote?: string;
}
export interface RoleExperience {
  readonly directMonths: number | null;
  readonly adjacentMonths: number | null;
  readonly hasPersonalProjectEvidence: boolean;
}
type MonthRange = readonly [first: number, last: number];

const MONTH_WORDS: Readonly<Record<string, number>> = {
  janvier: 1, janv: 1, january: 1, jan: 1, fevrier: 2, fevr: 2, february: 2, feb: 2,
  mars: 3, march: 3, mar: 3, avril: 4, avr: 4, april: 4, apr: 4, mai: 5, may: 5,
  juin: 6, june: 6, jun: 6, juillet: 7, juil: 7, july: 7, jul: 7,
  aout: 8, august: 8, aug: 8, septembre: 9, sept: 9, september: 9, sep: 9,
  octobre: 10, oct: 10, october: 10, novembre: 11, nov: 11, november: 11,
  decembre: 12, dec: 12, december: 12,
};
const ONGOING = /^(?:présent|present|current|en cours|aujourd['’]hui|à ce jour)$/iu;
const DURATION = /^(?:(\d{1,2})\s*(?:ans?|années?|years?)(?:\s*(?:et|and)?\s*(\d{1,2})\s*(?:mois|months?))?|(\d{1,3})\s*(?:mois|months?))$/iu;
const PERIOD_SPLIT = /\s+(?:[-–—à]|au|to|jusqu['’]à)\s+|\s*[–—]\s*/iu;

function monthIndex(value: string): number | undefined {
  const clean = value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const iso = /^(\d{4})-(\d{2})$/u.exec(clean);
  const slash = /^(\d{1,2})\/(\d{4})$/u.exec(clean);
  const named = /^([a-z]+)\.?\s+(\d{4})$/u.exec(clean);
  const year = iso ? Number(iso[1]) : Number(slash?.[2] ?? named?.[2]);
  const month = iso ? Number(iso[2]) : slash ? Number(slash[1]) : MONTH_WORDS[named?.[1] ?? ""];
  if (!Number.isInteger(year) || year < 1900 || month === undefined || month < 1 || month > 12) return undefined;
  return year * 12 + month - 1;
}

function parsePeriodQuote(quote: string, lastCompleteMonth: number): MonthRange | number | undefined {
  const text = quote.trim();
  const duration = DURATION.exec(text);
  if (duration) {
    const months = Number(duration[1] ?? 0) * 12 + Number(duration[2] ?? duration[3] ?? 0);
    return months > 0 ? months : undefined;
  }
  const spans = text.split(PERIOD_SPLIT);
  if (spans.length !== 2) return undefined;
  const first = monthIndex(spans[0] ?? "");
  const end = spans[1] ?? "";
  const until = ONGOING.test(end) ? lastCompleteMonth : monthIndex(end);
  if (first === undefined || until === undefined) return undefined;
  const last = Math.min(until, lastCompleteMonth);
  return last >= first ? [first, last] : undefined;
}

function exactQuote(text: string, quote: string): boolean {
  return quote.trim().length > 0 && text.includes(quote);
}

function unionMonths(periods: readonly MonthRange[]): number {
  const sorted = [...periods].sort(([startA], [startB]) => startA - startB);
  let union = 0;
  let previousEnd = -Infinity;
  for (const [first, last] of sorted) {
    union += Math.max(0, last - Math.max(first, previousEnd + 1) + 1);
    previousEnd = Math.max(last, previousEnd);
  }
  return union;
}

export function documentedRoleExperience(
  cvTextSent: string,
  entries: readonly CvExperienceEvidence[],
  asOfMonth: string,
): RoleExperience {
  const current = monthIndex(asOfMonth);
  if (current === undefined) throw new RangeError("Expected an explicit month for asOfMonth");
  const buckets = {
    direct: { periods: [] as MonthRange[], explicitDuration: 0 },
    adjacent: { periods: [] as MonthRange[], explicitDuration: 0 },
  };
  let projects = false;
  for (const entry of entries) {
    if (!exactQuote(cvTextSent, entry.entryQuote) || !exactQuote(entry.entryQuote, entry.roleQuote)) continue;
    if (entry.kind === "personal-project") {
      if (entry.relation === "direct" || entry.relation === "adjacent") projects = true;
      continue;
    }
    if ((entry.kind !== "employment" && entry.kind !== "apprenticeship") ||
        (entry.relation !== "direct" && entry.relation !== "adjacent") ||
        !entry.periodQuote || !exactQuote(entry.entryQuote, entry.periodQuote)) continue;
    const period = parsePeriodQuote(entry.periodQuote, current - 1);
    const bucket = buckets[entry.relation];
    if (typeof period === "number") {
      // An undated duration may overlap the dated periods or another duration.
      // Keep the conservative documented lower bound instead of adding it twice.
      bucket.explicitDuration = Math.max(bucket.explicitDuration, period);
    } else if (period) {
      bucket.periods.push(period);
    }
  }
  return {
    directMonths: Math.max(unionMonths(buckets.direct.periods), buckets.direct.explicitDuration) || null,
    adjacentMonths: Math.max(unionMonths(buckets.adjacent.periods), buckets.adjacent.explicitDuration) || null,
    hasPersonalProjectEvidence: projects,
  };
}

export interface ExperienceAssessment {
  readonly requirementFit: "meets-minimum" | "below-minimum" | "cv-experience-unconfirmed" | "offer-level-unspecified";
  readonly adjacentBonus: number;
  /** Apply issue #48's knockout cap afterwards, not inside this use case. */
  readonly scoreBeforeRequirementCap: number;
}

/** minimumMonths comes from an explicit minimum in the offer, never a keyword or source code. */
export function assessExperience(
  experience: RoleExperience,
  minimumMonths: number | null,
  professionalBaseScore: number,
  proposedAdjacentBonus: number,
): ExperienceAssessment {
  const requirementFit = minimumMonths === null || !Number.isFinite(minimumMonths) || minimumMonths < 0
    ? "offer-level-unspecified"
    : minimumMonths === 0 || (experience.directMonths !== null && experience.directMonths >= minimumMonths)
      ? "meets-minimum"
      : experience.directMonths === null ? "cv-experience-unconfirmed" : "below-minimum";
  const adjacentBonus = experience.adjacentMonths !== null && Number.isFinite(proposedAdjacentBonus)
    ? Math.max(0, Math.min(3, Math.trunc(proposedAdjacentBonus)))
    : 0;
  return {
    requirementFit,
    adjacentBonus,
    scoreBeforeRequirementCap: Number.isFinite(professionalBaseScore)
      ? Math.min(100, Math.max(0, professionalBaseScore) + adjacentBonus)
      : adjacentBonus,
  };
}

export const OFFER_LEVEL_UNSPECIFIED = "niveau d’expérience non précisé";
