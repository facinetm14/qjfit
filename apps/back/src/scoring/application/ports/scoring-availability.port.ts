import type { ScoringAvailability } from "../../domain/scoring-capacity.js";

export type CapacityAvailability = ScoringAvailability |
  { readonly status: "capacity-unavailable"; readonly retryAt: number };

export interface ScoringAvailabilityReader {
  inspect(): Promise<CapacityAvailability>;
}

export type ScoringCallDecision =
  | { readonly allowed: true; readonly probeId?: string }
  | { readonly allowed: false; readonly availability: CapacityAvailability };

export interface ScoringCapacityPort extends ScoringAvailabilityReader {
  acquire(input: { readonly requestId: string; readonly hasOffers: boolean }): Promise<ScoringCallDecision>;
  overload(retryAfter: string | null, probeId?: string): Promise<boolean>;
  finishProbe(probeId: string, validScores: number): Promise<boolean>;
}
