import type { MatchScoringResult } from "@scoring/domain/scored-job.entity.js";
import type { SkillEvidence } from "@scoring/domain/score.entity.js";
import type { MatchTicket } from "../../domain/match-ticket.entity.js";

export interface MatchTicketStorePort {
  createPending(id: string, createdAt: Date): Promise<void>;
  markCompleted(
    id: string,
    scoring: MatchScoringResult,
    remaining?: number,
    skillEvidenceByJob?: ReadonlyMap<string, readonly SkillEvidence[]>,
  ): Promise<void>;
  markFailed(id: string, error: string, remaining?: number): Promise<void>;
  get(id: string): Promise<MatchTicket | null>;
}
