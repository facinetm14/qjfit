import { createHash } from "node:crypto";
import type { Job } from "@jobs/domain/job.entity.js";

export interface IncrementalMatch {
  readonly expectedRevision: string;
  readonly evaluatedOfferDigests: readonly string[];
}

export function applyIncrementalMatch<T extends Pick<Job, "id" | "conditionsVersion">>(
  eligible: readonly T[],
  request: IncrementalMatch | undefined,
  rankingRevision: string | undefined,
) {
  if (!request || !rankingRevision || request.expectedRevision !== rankingRevision) {
    return { jobs: eligible, mode: "full" as const, skipped: 0 };
  }
  const evaluated = new Set(request.evaluatedOfferDigests);
  const jobs = eligible.filter(({ id, conditionsVersion }) => !conditionsVersion ||
    !evaluated.has(createHash("sha256").update(JSON.stringify([id, conditionsVersion])).digest("hex")));
  return { jobs, mode: "new-only" as const, skipped: eligible.length - jobs.length };
}
