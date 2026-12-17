import type { ScoredJob, ScoringReport } from "@scoring/domain/scored-job.entity.js";
import type { SkillEvidence } from "@scoring/domain/score.entity.js";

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
  readonly skillEvidenceByJob?: Readonly<Record<string, readonly SkillEvidence[]>>;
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
