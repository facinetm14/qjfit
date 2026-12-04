import type { Job } from "@jobs/domain/job.entity.js";
import type { ScoredJob } from "@scoring/domain/scored-job.entity.js";
import type { MatchTicket } from "../../../../domain/match-ticket.entity.js";

type SerializedJob = Omit<Job, "fetchedAt" | "publishedAt"> & {
  readonly fetchedAt: string;
  readonly publishedAt?: string | null;
};
type SerializedScoredJob = Omit<ScoredJob, "job"> & {
  readonly job: SerializedJob;
};

type SerializedMatchTicket =
  | { readonly id: string; readonly status: "pending"; readonly createdAt: string }
  | {
      readonly id: string;
      readonly status: "completed";
      readonly createdAt: string;
      readonly results: readonly SerializedScoredJob[];
    }
  | {
      readonly id: string;
      readonly status: "failed";
      readonly createdAt: string;
      readonly error: string;
    };

function serializeScoredJob(scoredJob: ScoredJob): SerializedScoredJob {
  const { fetchedAt, publishedAt, ...job } = scoredJob.job;
  return {
    ...scoredJob,
    job: {
      ...job,
      fetchedAt: fetchedAt.toISOString(),
      ...(publishedAt !== undefined ? { publishedAt: publishedAt?.toISOString() ?? null } : {}),
    },
  };
}

function deserializeScoredJob(scoredJob: SerializedScoredJob): ScoredJob {
  const { fetchedAt, publishedAt, ...job } = scoredJob.job;
  return {
    ...scoredJob,
    job: {
      ...job,
      fetchedAt: new Date(fetchedAt),
      ...(publishedAt !== undefined ? { publishedAt: publishedAt ? new Date(publishedAt) : null } : {}),
    },
  };
}

export function serializeMatchTicket(ticket: MatchTicket): string {
  const base = { id: ticket.id, createdAt: ticket.createdAt.toISOString() };

  if (ticket.status === "completed") {
    return JSON.stringify({
      ...base,
      status: "completed",
      results: ticket.results.map(serializeScoredJob),
    });
  }

  if (ticket.status === "failed") {
    return JSON.stringify({ ...base, status: "failed", error: ticket.error });
  }

  return JSON.stringify({ ...base, status: "pending" });
}

export function deserializeMatchTicket(json: string): MatchTicket {
  const record = JSON.parse(json) as SerializedMatchTicket;
  const createdAt = new Date(record.createdAt);

  if (record.status === "completed") {
    return {
      id: record.id,
      status: "completed",
      createdAt,
      results: record.results.map(deserializeScoredJob),
    };
  }

  if (record.status === "failed") {
    return {
      id: record.id,
      status: "failed",
      createdAt,
      error: record.error,
    };
  }

  return { id: record.id, status: "pending", createdAt };
}
