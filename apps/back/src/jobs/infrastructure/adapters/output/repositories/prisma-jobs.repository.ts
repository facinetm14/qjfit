import { inject, injectable } from "inversify";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { Job } from "@jobs/domain/job.entity.js";
import { extractJobDescriptionEvidence } from "@jobs/domain/job-description-evidence.js";
import { findMatchingOffer } from "@jobs/domain/job-identity.js";
import type { NormalizedJobInput } from "@jobs/domain/normalized-job.entity.js";
import type { JobsRepositoryPort } from "@jobs/application/ports/jobs-repository.port.js";
import { toDomainJob } from "./job.mapper.js";
import { TYPES } from "@composition-root/container/types.js";

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

@injectable()
export class PrismaJobsRepository implements JobsRepositoryPort {
  constructor(@inject(TYPES.PrismaClient) private readonly prisma: PrismaClient) {}

  async createIfNotExists(input: NormalizedJobInput): Promise<Job | null> {
    const existing = await this.findDuplicate(input);
    if (existing) {
      await this.enrichIfIncomplete(existing, input.description);
      await this.refreshSourceMetadata(existing, input);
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
          salaryLabel: input.salaryLabel ?? null,
          salaryMin: input.salaryMin ?? null,
          salaryMax: input.salaryMax ?? null,
        },
      });

      return toDomainJob(created);
    } catch (error) {
      if (!isUniqueConstraintViolation(error)) {
        throw error;
      }
      const winner = await this.findDuplicate(input);
      if (winner) {
        await this.enrichIfIncomplete(winner, input.description);
        await this.refreshSourceMetadata(winner, input);
      }
      return null;
    }
  }

  async findMany(): Promise<readonly Job[]> {
    const records = await this.prisma.job.findMany();
    return records.map(toDomainJob);
  }

  private async findDuplicate(input: NormalizedJobInput) {
    const duplicates = await this.prisma.job.findMany({
      where: {
        OR: [
          { dedupKey: input.dedupKey },
          ...(input.sourceJobId
            ? [{ source: input.source, sourceJobId: input.sourceJobId }]
            : []),
        ],
      },
      select: {
        id: true, description: true, source: true, sourceJobId: true,
        url: true, publishedAt: true, contractType: true,
      },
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
        ...(input.salaryLabel === undefined ? {} : {
          salaryLabel: input.salaryLabel,
          salaryMin: input.salaryMin ?? null,
          salaryMax: input.salaryMax ?? null,
        }),
      },
    });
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
