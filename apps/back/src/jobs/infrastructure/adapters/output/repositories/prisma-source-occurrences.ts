import type { JobSourceEvidence, JobSourceOccurrence, PrismaClient } from "@prisma/client";
import {
  knownOfferSource, recordOccurrence,
  type OccurrenceObservation, type OfferOccurrence,
} from "@jobs/domain/source-occurrence.js";

const domainEvidence: Record<JobSourceEvidence, OfferOccurrence["evidence"]> = {
  UNVERIFIED: "unverified",
  LISTING_PRESENT: "listing-present",
  PROVIDER_CONFIRMED_OPEN: "provider-confirmed-open",
  PROVIDER_CONFIRMED_CLOSED: "provider-confirmed-closed",
};

const storageEvidence: Record<OfferOccurrence["evidence"], JobSourceEvidence> = {
  "unverified": "UNVERIFIED",
  "listing-present": "LISTING_PRESENT",
  "provider-confirmed-open": "PROVIDER_CONFIRMED_OPEN",
  "provider-confirmed-closed": "PROVIDER_CONFIRMED_CLOSED",
};

export function occurrenceFromRecord(row: JobSourceOccurrence): OfferOccurrence | null {
  if (!knownOfferSource(row.source)) return null;
  return {
    jobId: row.jobId, source: row.source, sourceOfferId: row.sourceOfferId,
    publicUrl: row.publicUrl, evidence: domainEvidence[row.evidence], observedAt: row.observedAt.getTime(),
  };
}

export async function persistSourceOccurrence(
  prisma: PrismaClient,
  observation: OccurrenceObservation,
): Promise<void> {
  if (observation.kind === "not-observed" || !Number.isFinite(new Date(observation.observedAt).getTime())) return;
  const key = { source: observation.source, sourceOfferId: observation.sourceOfferId };
  // Compare-and-swap prevents a concurrent listing replay from flipping an
  // explicit close at the same instant, and never rebinds an occurrence.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await prisma.jobSourceOccurrence.findUnique({ where: { source_sourceOfferId: key } });
    const previous = current ? occurrenceFromRecord(current) : null;
    const next = recordOccurrence(previous, observation);
    if (!next || next === previous) return;
    const data = {
      publicUrl: next.publicUrl,
      evidence: storageEvidence[next.evidence],
      observedAt: new Date(next.observedAt),
    };
    const result = current
      ? await prisma.jobSourceOccurrence.updateMany({
          where: { ...key, jobId: next.jobId, evidence: current.evidence, observedAt: current.observedAt },
          data,
        })
      : await prisma.jobSourceOccurrence.createMany({
          data: { ...key, jobId: next.jobId, ...data },
          skipDuplicates: true,
        });
    if (result.count > 0) return;
  }
  throw new Error("Could not reconcile concurrent offer-source observations");
}
