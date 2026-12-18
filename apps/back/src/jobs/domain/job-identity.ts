import type { Job } from "./job.entity.js";
import type { NormalizedJobInput } from "./normalized-job.entity.js";

type OfferIdentity = Pick<Job, "id" | "source" | "sourceJobId" | "contractType" | "url" | "description" | "publishedAt">;

function validIdentifier(value: string): boolean {
  return /^(?:job[-_])?(?:\d{4,}|[0-9]{3}[a-z]{4}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu.test(value);
}

function specificApplicationUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const path = url.pathname.replace(/\/+$/u, "");
    const lastSegment = path.split("/").at(-1) ?? "";
    const jobPage = /(?:^|\/)(?:jobs?|offres?|postings?|vacanc(?:y|ies)|positions?)(?:\/|-)/iu.test(path) && validIdentifier(lastSegment);
    const atsPage = /^(?:jobs\.lever\.co|jobs\.ashbyhq\.com)$/iu.test(url.hostname) && validIdentifier(lastSegment);
    const jobParameter = [...url.searchParams].some(([name, id]) =>
      /^(?:job_?id|gh_jid|offer_?id)$/iu.test(name) && validIdentifier(id),
    );
    if (!jobPage && !atsPage && !jobParameter) return null;
    // Tracking data does not identify a vacancy. Retain the remaining query
    // and fragment: on some ATSs those select the actual application.
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/iu.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    url.pathname = path;
    return url.href;
  } catch {
    return null;
  }
}

export function findMatchingOffer<T extends OfferIdentity>(
  candidates: readonly T[],
  input: NormalizedJobInput,
): T | undefined {
  if (input.sourceJobId) {
    const exactSource = candidates.find((candidate) =>
      candidate.source === input.source && candidate.sourceJobId === input.sourceJobId,
    );
    if (exactSource) return exactSource;
  } else {
    // Recollating the exact same unattributed record must not create another
    // row. Do not equate two anonymous offers just because the heading agrees.
    const exactRepeat = candidates.filter((candidate) =>
      candidate.source === input.source &&
      candidate.sourceJobId === null &&
      candidate.contractType === input.contractType &&
      candidate.url === input.url &&
      candidate.description === input.description &&
      candidate.publishedAt?.getTime() === input.publishedAt?.getTime(),
    );
    if (exactRepeat.length === 1) return exactRepeat[0];
    if (exactRepeat.length > 1) return undefined;
  }

  const application = specificApplicationUrl(input.url);
  if (!application) return undefined;
  const matchingApplications = candidates.filter((candidate) =>
    (input.contractType === "Other" || candidate.contractType === "Other" || candidate.contractType === input.contractType) &&
    specificApplicationUrl(candidate.url) === application,
  );
  return matchingApplications.length === 1 ? matchingApplications[0] : undefined;
}
