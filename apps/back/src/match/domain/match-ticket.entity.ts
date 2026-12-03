import type { ScoredJob, ScoringReport } from "@scoring/domain/scored-job.entity.js";

export interface PendingMatchTicket {
  readonly id: string;
  readonly status: "pending";
  readonly createdAt: Date;
}

export interface CompletedMatchTicket {
  readonly id: string;
  readonly status: "completed";
  readonly createdAt: Date;
  readonly results: readonly ScoredJob[];
  readonly report?: ScoringReport;
  readonly remaining?: number;
}

export interface FailedMatchTicket {
  readonly id: string;
  readonly status: "failed";
  readonly createdAt: Date;
  readonly error: string;
  readonly remaining?: number;
}

export type MatchTicket =
  | PendingMatchTicket
  | CompletedMatchTicket
  | FailedMatchTicket;
