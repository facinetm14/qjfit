import type { SkillEvidence, ScoringQualificationQuote } from "../../domain/score.entity.js";
import {
  isOnlyOptionalQualification,
  verifiesQualificationExcerpt,
  type JobDescriptionContext,
} from "../../domain/job-description-context.js";
import { hasVerifiedSkillMention } from "./verify-skill-evidence.js";

const KNOCKOUT_CAP = 74;
const MAX_DOCUMENTED_OPTIONAL_BONUS = 3;

interface QualificationScoringInput {
  readonly cvMarkdown: string;
  readonly context: JobDescriptionContext;
  readonly score: number;
  readonly missingSkills: readonly string[];
  readonly knockoutGaps?: readonly ScoringQualificationQuote[];
  readonly optionalQualifications?: readonly ScoringQualificationQuote[];
  readonly verifiedSkills?: readonly SkillEvidence[];
}

function labelKey(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/gu, " ");
}

export function applyQualificationScoring(input: QualificationScoringInput): {
  readonly score: number; readonly missingSkills: readonly string[];
} {
  const hasCvEvidence = (qualification: string): boolean => {
    const key = labelKey(qualification);
    return input.verifiedSkills?.some(item => labelKey(item.skill) === key) ??
      false;
  };
  const supportedKnockouts = new Map<string, string>();
  for (const candidate of input.knockoutGaps ?? []) {
    if (!verifiesQualificationExcerpt(input.context.knockoutExcerpts, candidate.qualification, candidate.jobExcerpt, "knockout")) continue;
    if (hasCvEvidence(candidate.qualification)) continue;
    // A provider can claim that a skill is missing while ignoring an explicit
    // mention. Check positive evidence in the final CV, not the uploaded file.
    if (input.cvMarkdown.split(/\r\n?|\n/u).some(excerpt =>
      excerpt.trim() && hasVerifiedSkillMention(input.cvMarkdown, {
        skill: candidate.qualification,
        level: "",
        excerpt,
      })
    )) continue;
    supportedKnockouts.set(labelKey(candidate.qualification), candidate.qualification);
  }

  const supportedOptional = new Set<string>();
  for (const candidate of input.optionalQualifications ?? []) {
    if (!verifiesQualificationExcerpt(input.context.optionalExcerpts, candidate.qualification, candidate.jobExcerpt, "optional")) continue;
    if (!isOnlyOptionalQualification(input.context, candidate.qualification) || !hasCvEvidence(candidate.qualification)) continue;
    supportedOptional.add(labelKey(candidate.qualification));
  }

  const withBonus = Math.min(100, input.score + Math.min(MAX_DOCUMENTED_OPTIONAL_BONUS, supportedOptional.size));
  const score = supportedKnockouts.size ? Math.min(KNOCKOUT_CAP, withBonus) : withBonus;
  const missingSkills = input.missingSkills.filter(skill =>
    !supportedKnockouts.has(labelKey(skill)) && !isOnlyOptionalQualification(input.context, skill)
  );
  for (const qualification of supportedKnockouts.values()) {
    missingSkills.push("Exigence éliminatoire non confirmée : " + qualification + ".");
  }
  return { score, missingSkills };
}
