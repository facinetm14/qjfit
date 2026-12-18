import type { ScoringAvailability } from "../../domain/scoring-capacity.js";

export type CapacityAvailability = ScoringAvailability |
  { readonly status: "capacity-unavailable"; readonly retryAt: number };

export interface ScoringAvailabilityReader {
  inspect(): Promise<CapacityAvailability>;
}
