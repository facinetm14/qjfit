import { createHash } from "node:crypto";
import { inject, injectable } from "inversify";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { Job } from "@jobs/domain/job.entity.js";
import { extractJobDescriptionEvidence } from "@jobs/domain/job-description-evidence.js";
import { findMatchingOffer } from "@jobs/domain/job-identity.js";
import { knownOfferSource, offerAvailability, type OccurrenceObservation, type OfferAvailability } from "@jobs/domain/source-occurrence.js";
import { selectSalaryEvidence, type SalaryEvidence } from "@jobs/domain/salary-evidence.js";
import type { NormalizedJobInput } from "@jobs/domain/normalized-job.entity.js";
import type { JobsRepositoryPort } from "@jobs/application/ports/jobs-repository.port.js";
import { toDomainJob } from "./job.mapper.js";
import { occurrenceFromRecord, persistSourceOccurrence } from "./prisma-source-occurrences.js";
import { TYPES } from "@composition-root/container/types.js";

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}


// Source occurrences may have enriched a job with data from the withdrawn
// provider. Quarantine those records (without deleting data or history).
const RETAINED_JOB = {
  source: { not: "france-travail" },
  sourceOccurrences: { none: { source: "france-travail" } },
} satisfies Prisma.JobWhereInput;

const DUPLICATE_JOB = {
  id: true, description: true, source: true, sourceJobId: true,
  url: true, publishedAt: true, contractType: true,
} satisfies Prisma.JobSelect;

const SALARY_COLUMNS = {
  salaryLabel: true, salaryOrigin: true, salarySourceKey: true, salaryMin: true, salaryMax: true,
} satisfies Prisma.JobSelect;

const noSalary: SalaryEvidence = { origin: "unknown", sourceKey: null, label: null, min: null, max: null };

function observeSalary(input: NormalizedJobInput): SalaryEvidence {
  return {
    origin: input.salaryOrigin ?? "unknown",
    sourceKey: createHash("sha256").update(JSON.stringify([input.source, input.sourceJobId ?? input.url])).digest("hex"),
    label: input.salaryLabel?.trim() || null,
    min: input.salaryMin ?? null,
    max: input.salaryMax ?? null,
  };
}

function salaryWrite(evidence: SalaryEvidence) {
  return {
    salaryLabel: evidence.label,
    salaryOrigin: evidence.sourceKey ? evidence.origin : null,
    salarySourceKey: evidence.sourceKey,
    salaryMin: evidence.min,
    salaryMax: evidence.max,
  };
}

@injectable()
export class PrismaJobsRepository implements JobsRepositoryPort {
  constructor(@inject(TYPES.PrismaClient) private readonly prisma: PrismaClient) {}

  async createIfNotExists(input: NormalizedJobInput): Promise<Job | null> {
    if (input.source === "france-travail") return null;
    if (input.sourceJobId && knownOfferSource(input.source)) {
      // A retained provider's native ID can still be attached to a historical
      // mixed-source row. Do not enrich or detach that quarantined record.
      const quarantined = await this.prisma.job.findFirst({
        where: {
          NOT: RETAINED_JOB,
          OR: [
            { source: input.source, sourceJobId: input.sourceJobId },
            { sourceOccurrences: { some: { source: input.source, sourceOfferId: input.sourceJobId } } },
          ],
        },
        select: { id: true },
      });
      if (quarantined) return null;
    }
    const observedAt = Date.now();
    const observed = selectSalaryEvidence(noSalary, observeSalary(input));
    const existing = await this.findDuplicate(input);
    if (existing) {
      await this.enrichIfIncomplete(existing, input.description);
      await this.refreshSourceMetadata(existing, input);
      await this.refreshSalary(existing.id, observed);
      await this.recordListing(existing.id, input, observedAt);
      return null;
    }

    try {
      const created = await this.prisma.job.create({
        data: {
          title: input.title,
          company: input.company,
          location: input.location,
          contractType: input.contractType,
          remotePolicy: input.remotePolicy,
          description: input.description,
          url: input.url,
          source: input.source,
          sourceJobId: input.sourceJobId,
          dedupKey: input.dedupKey,
          fetchedAt: input.fetchedAt,
          publishedAt: input.publishedAt ?? null,
          ...salaryWrite(observed),
        },
      });

      await this.recordListing(created.id, input, observedAt);
      return toDomainJob(created);
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      const winner = await this.findDuplicate(input);
      if (winner) {
        await this.enrichIfIncomplete(winner, input.description);
        await this.refreshSourceMetadata(winner, input);
        await this.refreshSalary(winner.id, observed);
        await this.recordListing(winner.id, input, observedAt);
      }
      return null;
    }
  }

  async findMany(): Promise<readonly Job[]> {
    const records = await this.prisma.job.findMany({ where: RETAINED_JOB, include: { sourceOccurrences: true } });
    const now = Date.now();
    return records.map((row) => {
      const job = toDomainJob(row);
      const occurrences = row.sourceOccurrences.flatMap((source) => occurrenceFromRecord(source) ?? []);
      return occurrences.length ? { ...job, availability: offerAvailability(occurrences, now) } : job;
    });
  }

  async recordSourceObservation(observation: OccurrenceObservation): Promise<void> {
    if (observation.kind !== "not-observed" && observation.source === "france-travail") return;
    await persistSourceOccurrence(this.prisma, observation);
  }

  async readAvailability(jobIds: readonly string[], now: number): Promise<ReadonlyMap<string, OfferAvailability>> {
    const jobs = await this.prisma.job.findMany({
      where: { ...RETAINED_JOB, id: { in: [...new Set(jobIds)] } },
      select: { id: true, sourceOccurrences: true },
    });
    return new Map(jobs.map((job) => [
      job.id,
      offerAvailability(job.sourceOccurrences.flatMap((row) => occurrenceFromRecord(row) ?? []), now),
    ]));
  }

  private async recordListing(jobId: string, input: NormalizedJobInput, observedAt: number): Promise<void> {
    const { source, sourceJobId } = input;
    if (!sourceJobId || !knownOfferSource(source)) return;
    await this.recordSourceObservation({
      kind: "listing-present", jobId, source, sourceOfferId: sourceJobId, publicUrl: input.url, observedAt,
    });
  }

  private async findDuplicate(input: NormalizedJobInput) {
    if (input.sourceJobId && knownOfferSource(input.source)) {
      const known = await this.prisma.jobSourceOccurrence.findUnique({
        where: { source_sourceOfferId: { source: input.source, sourceOfferId: input.sourceJobId }, job: { is: RETAINED_JOB } },
        select: { job: { select: DUPLICATE_JOB } },
      });
      if (known) return known.job;
    }
    const duplicates = await this.prisma.job.findMany({
      where: {
        ...RETAINED_JOB,
        OR: [
          { dedupKey: input.dedupKey },
          ...(input.sourceJobId
            ? [{ source: input.source, sourceJobId: input.sourceJobId }]
            : []),
        ],
      },
      select: DUPLICATE_JOB,
      orderBy: { createdAt: "asc" },
    });

    return findMatchingOffer(duplicates, input);
  }

  private async refreshSourceMetadata(
    existing: Pick<Job, "id" | "source" | "sourceJobId" | "contractType">,
    input: NormalizedJobInput,
  ): Promise<void> {
    if (!input.sourceJobId || existing.source !== input.source || existing.sourceJobId !== input.sourceJobId) {
      if (existing.contractType === "Other" && input.contractType !== "Other") {
        await this.prisma.job.updateMany({
          where: { id: existing.id, contractType: "Other" },
          data: { contractType: input.contractType },
        });
      }
      return;
    }
    if (input.publishedAt) {
      await this.prisma.job.updateMany({
        where: { id: existing.id, publishedAt: null },
        data: { publishedAt: input.publishedAt },
      });
    }
    await this.prisma.job.updateMany({
      where: { id: existing.id },
      data: {
        ...(input.contractType === "Other" ? {} : { contractType: input.contractType }),
        remotePolicy: input.remotePolicy,
      },
    });
  }

  private async refreshSalary(id: string, observed: SalaryEvidence): Promise<void> {
    if (!observed.sourceKey) return;
    // Two collection signatures can refresh the same row concurrently. Compare
    // the whole salary observation so a stale platform read cannot overwrite
    // an employer range that won in another worker.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await this.prisma.job.findUnique({ where: { id }, select: SALARY_COLUMNS });
      if (!current) return;
      const chosen = selectSalaryEvidence({
        origin: current.salaryOrigin ?? "unknown",
        sourceKey: current.salarySourceKey,
        label: current.salaryLabel,
        min: current.salaryMin,
        max: current.salaryMax,
      }, observed);
      const next = salaryWrite(chosen);
      if (next.salaryLabel === current.salaryLabel && next.salaryOrigin === current.salaryOrigin &&
          next.salarySourceKey === current.salarySourceKey && next.salaryMin === current.salaryMin &&
          next.salaryMax === current.salaryMax) return;
      const result = await this.prisma.job.updateMany({ where: { id, ...current }, data: next });
      if (result.count > 0) return;
    }
    throw new Error("Could not reconcile concurrent salary updates");
  }

  private async enrichIfIncomplete(
    existing: Pick<Job, "id" | "description">,
    description: string,
  ): Promise<void> {
    if (
      extractJobDescriptionEvidence(existing.description).length > 0 ||
      extractJobDescriptionEvidence(description).length === 0
    ) {
      return;
    }

    // Compare the description read above so a concurrent enrichment wins.
    await this.prisma.job.updateMany({
      where: { id: existing.id, description: existing.description },
      data: { description },
    });
  }
}
