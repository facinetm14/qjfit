import type { Job } from "@jobs/domain/job.entity.js";

export interface ScoredJob {
  readonly job: Job;
  readonly score: number;
  readonly summary: string;
  readonly matchReasons: readonly string[];
  readonly missingSkills: readonly string[];
  readonly seniorityFit: string;
  readonly redFlags: readonly string[];
  readonly rankingScore: number;
}

export interface ScoringReport {
  readonly eligible: number;
  readonly sent: number;
  readonly evaluated: number;
  readonly appliedMinimumSalary?: number;
  readonly rankingRevision?: string;
  readonly analysisMode?: "full" | "new-only";
  readonly alreadyEvaluated?: number;
}

export interface MatchScoringResult {
  readonly results: readonly ScoredJob[];
  readonly report: ScoringReport;
}
