import { z } from "zod";
import {
  MAX_SKILL_EVIDENCE_EXCERPT_LENGTH,
  MAX_SKILL_EVIDENCE_PER_JOB,
  type ScoreResult,
} from "../../domain/score.entity.js";

const skillEvidenceSchema = z.object({
  skill: z.string().trim().min(1),
  level: z.string().trim().min(1),
  excerpt: z.string().max(MAX_SKILL_EVIDENCE_EXCERPT_LENGTH).refine((excerpt) => excerpt.trim().length > 0),
});

const scoreResultSchema = z.object({
  jobId: z.string().min(1),
  score: z.number().min(0).max(100),
  summary: z.string(),
  matchReasons: z.array(z.string()),
  missingSkills: z.array(z.string()),
  seniorityFit: z.string(),
  redFlags: z.array(z.string()),
  // Reject the score if its evidence exceeds the limit. Truncating the array
  // could leave excerpts from discarded entries in the result descriptions.
  skillEvidence: z.custom<readonly unknown[]>(Array.isArray).catch([])
    .refine((entries) => entries.length <= MAX_SKILL_EVIDENCE_PER_JOB).optional(),
  rawResponse: z.unknown().optional(),
});

/**
 * Validates one item from a scoring batch response against the shape PRD
 * §3.4 documents (AGENTS.md rule 7: an external provider's response is
 * never trusted without validation). Returns null rather than throwing, so
 * the caller can log and drop just this one item — not the whole batch
 * (issue #16).
 */
export function parseScoreResult(raw: unknown): ScoreResult | null {
  const parsed = scoreResultSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }

  const { skillEvidence: candidates, ...score } = parsed.data;
  const skillEvidence = candidates?.flatMap((candidate) => {
    const evidence = skillEvidenceSchema.safeParse(candidate);
    return evidence.success ? [evidence.data] : [];
  });

  return {
    ...score,
    ...(skillEvidence?.length ? { skillEvidence } : {}),
    rawResponse: score.rawResponse ?? raw,
  };
}
