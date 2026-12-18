import type { RoleExperience } from "@cv/domain/documented-role-experience.js";
import type { Job } from "@jobs/domain/job.entity.js";

export interface ScoringPreferences {
  readonly targetRole?: string | undefined;
  readonly minimumSalary?: number | undefined;
  readonly documentedExperience?: RoleExperience | undefined;
}

export class ScoringProviderOverloadedError extends Error {
  constructor(readonly status: 429 | 503, readonly retryAfter: string | null) {
    super(`Scoring provider temporarily unavailable (${status})`);
  }
}

export interface ScoringProviderPort {
  /**
   * One call scores a whole batch: the CV is sent once alongside every job
   * in the batch (issue #16), instead of once per job. The return type is
   * `unknown[]`, not `ScoreResult[]` — a batch response is untrusted
   * external input until each item is validated (see
   * `validate-score-result.ts`); a malformed item must not silently pass as
   * a well-typed `ScoreResult` before that check runs.
   */
  scoreBatch(cvMarkdown: string, jobs: readonly Job[], preferences?: ScoringPreferences): Promise<readonly unknown[]>;
}
