import { z } from "zod";
import type { Job } from "@jobs/domain/job.entity.js";
import { permitsRemoteTerritory } from "./remote-work-territory.js";

const criteriaSchema = z.object({
  targetRole: z.string().trim().min(1).max(160).optional(),
  publishedWithinHours: z.enum(["24", "48", "72"]).transform(Number).optional(),
  remotePolicy: z.enum(["Full", "Hybrid", "OnSite"]).optional(),
  minimumSalary: z.string().regex(/^\d{1,9}$/).transform(Number).optional(),
});

export type MatchCriteria = z.infer<typeof criteriaSchema>;

export function parseSearchCriteria(body: unknown): MatchCriteria {
  return criteriaSchema.parse(body);
}

export function matchesSearchCriteria(
  job: Pick<Job, "publishedAt" | "remotePolicy" | "salaryMax" | "contractType" | "description" | "availability">,
  criteria: MatchCriteria,
  now: Date,
  visitorLocation: string | null = null,
): boolean {
  if (job.availability?.status === "closed") return false;
  if (criteria.publishedWithinHours !== undefined) {
    const age = job.publishedAt ? now.getTime() - job.publishedAt.getTime() : Number.NaN;
    if (!(age >= 0 && age <= criteria.publishedWithinHours * 3_600_000)) return false;
  }
  if (criteria.remotePolicy && job.remotePolicy !== criteria.remotePolicy) return false;
  if (criteria.remotePolicy === "Full" && !permitsRemoteTerritory(job.description, visitorLocation)) return false;
  return criteria.minimumSalary === undefined ||
    (job.contractType !== "Freelance" && job.salaryMax != null && job.salaryMax >= criteria.minimumSalary);
}
