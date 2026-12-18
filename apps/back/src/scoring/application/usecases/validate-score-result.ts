import { z } from "zod";
import {
  MAX_SKILL_EVIDENCE_EXCERPT_LENGTH,
  MAX_SKILL_EVIDENCE_PER_JOB,
  type ScoreResult,
} from "../../domain/score.entity.js";

const declaredExcerptSchema = z.object({
  excerpt: z.string().refine((excerpt) => excerpt.trim().length > 0),
});

const skillEvidenceSchema = declaredExcerptSchema.extend({
  skill: z.string().trim().min(1),
  level: z.string().trim().min(1),
}).refine(({ excerpt }) => excerpt.length <= MAX_SKILL_EVIDENCE_EXCERPT_LENGTH);

const qualificationQuoteSchema = z.object({
  qualification: z.string().trim().min(2).max(100).refine(label => !/[\r\n]/u.test(label)),
  jobExcerpt: z.string().trim().min(4).max(2_000),
});

function validatedQualificationQuotes(value: unknown): readonly z.infer<typeof qualificationQuoteSchema>[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((entry: unknown) => {
    const checked = qualificationQuoteSchema.safeParse(entry);
    return checked.success ? [checked.data] : [];
  });
}

const scoreResultSchema = z.object({
  jobId: z.string().min(1),
  score: z.number().min(0).max(100),
  summary: z.string(),
  matchReasons: z.array(z.string()),
  missingSkills: z.array(z.string()),
  seniorityFit: z.string(),
  redFlags: z.array(z.string()),
  adjacentExperienceBonus: z.number().int().min(0).optional().catch(undefined),
  // Reject the score if its evidence exceeds the limit. Truncating the array
  // could leave excerpts from discarded entries in the result descriptions.
  skillEvidence: z.custom<readonly unknown[]>(Array.isArray).catch([])
    .refine((entries) => entries.length <= MAX_SKILL_EVIDENCE_PER_JOB).optional(),
  knockoutGaps: z.unknown().optional(),
  optionalQualifications: z.unknown().optional(),
  rawResponse: z.unknown().optional(),
});

/**
 * Validates one item from a scoring batch response against the shape PRD
 * §3.4 documents (AGENTS.md rule 7: an external provider's response is
 * never trusted without validation). Returns null rather than throwing, so
 * the caller can log and drop just this one item — not the whole batch
 * (issue #16).
 */
export function parseScoreResult(raw: unknown): (ScoreResult & {
  readonly declaredExcerpts?: readonly string[];
}) | null {
  const parsed = scoreResultSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }

  const { skillEvidence: candidates, knockoutGaps: rawKnockoutGaps,
    optionalQualifications: rawOptionalQualifications, adjacentExperienceBonus, ...score } = parsed.data;
  const knockoutGaps = validatedQualificationQuotes(rawKnockoutGaps);
  const optionalQualifications = validatedQualificationQuotes(rawOptionalQualifications);
  // Even an excerpt with unusable skill metadata can be repeated in the explanation.
  const declaredExcerpts = candidates?.flatMap((candidate) => {
    const declared = declaredExcerptSchema.safeParse(candidate);
    return declared.success ? [declared.data.excerpt] : [];
  });
  const skillEvidence = candidates?.flatMap((candidate) => {
    const evidence = skillEvidenceSchema.safeParse(candidate);
    return evidence.success ? [evidence.data] : [];
  });

  return {
    ...score,
    ...(adjacentExperienceBonus !== undefined ? { adjacentExperienceBonus } : {}),
    ...(knockoutGaps.length ? { knockoutGaps } : {}),
    ...(optionalQualifications.length ? { optionalQualifications } : {}),
    ...(declaredExcerpts?.length ? { declaredExcerpts } : {}),
    ...(skillEvidence?.length ? { skillEvidence } : {}),
    rawResponse: score.rawResponse ?? raw,
  };
}
