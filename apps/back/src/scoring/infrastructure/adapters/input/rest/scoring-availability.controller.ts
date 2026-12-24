import { Router } from "express";
import type { CapacityAvailability, ScoringAvailabilityReader } from "../../../../application/ports/scoring-availability.port.js";

export interface ScoringAvailabilityPolicy {
  readonly enforced: boolean;
  readonly ipQuotaEnabled: boolean;
  readonly jobSourcesConfigured?: boolean;
}

export function createScoringAvailabilityRouter(reader: ScoringAvailabilityReader, policy?: ScoringAvailabilityPolicy): Router {
  const router = Router();
  router.get("/", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (policy?.jobSourcesConfigured === false) {
      res.status(200).json({ status: "source-unavailable", ...policy });
      return;
    }
    let availability: CapacityAvailability;
    try {
      availability = await reader.inspect();
    } catch {
      // Avoid exposing internal or upstream failure details to anonymous clients.
      availability = { status: "capacity-unavailable", retryAt: Date.now() + 60_000 };
    }
    const { status } = availability;
    const retryAt = "retryAt" in availability ? availability.retryAt : undefined;
    if (status === "capacity-unavailable") {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((availability.retryAt - Date.now()) / 1000))));
    }
    res.status(status === "capacity-unavailable" ? 503 : 200).json({
      status,
      ...(policy ?? {}),
      ...(retryAt === undefined ? {} : { retryAt: new Date(retryAt).toISOString() }),
      ...(status === "checking" ? { probeAvailable: availability.probeAvailable } : {}),
    });
  });
  return router;
}
