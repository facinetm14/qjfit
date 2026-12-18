export const MAX_SKILL_EVIDENCE_EXCERPT_LENGTH = 200;
export const MAX_SKILL_EVIDENCE_PER_JOB = 32;

export interface SkillEvidence {
  readonly skill: string;
  readonly level: string;
  readonly excerpt: string;
}

export interface ScoringQualificationQuote {
  readonly qualification: string;
  readonly jobExcerpt: string;
}

export interface ScoreResult {
  readonly jobId: string;
  readonly score: number;
  readonly summary: string;
  readonly matchReasons: readonly string[];
  readonly missingSkills: readonly string[];
  readonly seniorityFit: string;
  readonly redFlags: readonly string[];
  readonly adjacentExperienceBonus?: number;
  readonly knockoutGaps?: readonly ScoringQualificationQuote[];
  readonly optionalQualifications?: readonly ScoringQualificationQuote[];
  readonly skillEvidence?: readonly SkillEvidence[];
  readonly rawResponse: unknown;
}
