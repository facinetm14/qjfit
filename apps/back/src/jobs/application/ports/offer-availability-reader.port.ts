import type { OfferAvailability } from "../../domain/source-occurrence.js";

export interface OfferAvailabilityReader {
  readAvailability(jobIds: readonly string[], now: number): Promise<ReadonlyMap<string, OfferAvailability>>;
}
