// PRD §3.4: freshness can move close matches, not dominate relevance.
export const DEFAULT_DECAY_DAYS = 14;
export const MAX_FRESHNESS_PENALTY = 5;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function daysSince(from: Date, now: Date): number {
  return Math.floor((now.getTime() - from.getTime()) / MS_PER_DAY);
}

export function computeRankingScore(
  score: number,
  daysSincePosted: number,
  decayDays: number = DEFAULT_DECAY_DAYS,
): number {
  const ageDays = Math.max(0, daysSincePosted);
  const penalty = MAX_FRESHNESS_PENALTY * (1 - Math.exp(-ageDays / decayDays));
  return Math.max(0, score - penalty);
}
