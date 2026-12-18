import type { SkillEvidence } from "../../domain/score.entity.js";

function tokens(text: string): string {
  return ` ${text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ").trim()} `;
}

// Keep aliases narrow and unambiguous. Related technologies and abbreviations
// such as "JS" are not proof of proficiency with a specific framework.
const skillAliases = [
  ["node js", "nodejs"],
  ["react js", "reactjs", "react"],
  ["vue js", "vuejs", "vue"],
  ["nest js", "nestjs"],
  ["postgresql", "postgres"],
  ["typescript", "type script"],
];

const negative = /(?:^| )(?:pas|aucun(?:e|es|s)?|sans|jamais|no|not|never|without|lack(?:s|ing)?|non (?:maitrise(?:e)?|utilise(?:e)?|acquis(?:e)?))(?: |$)/u;

/**
 * An exact quote can establish a mention in the CV, not verify the model's
 * level assessment. Fail closed for unrelated evidence or ambiguous negation.
 */
export function hasVerifiedSkillMention(
  cvMarkdown: string,
  { skill, excerpt }: SkillEvidence,
): boolean {
  const skillName = tokens(skill).trim();
  if (!skillName || !/[\p{L}\p{N}]/u.test(skillName)) return false;
  const aliases = skillAliases.find((group) => group.includes(skillName)) ?? [skillName];
  if (!aliases.some((alias) => tokens(excerpt).includes(` ${alias} `))) return false;

  // Check surrounding text as well: a model might quote only the affirmative-
  // looking substring within a line such as "Aucune expérience en NestJS".
  for (let index = cvMarkdown.indexOf(excerpt); index !== -1;
    index = cvMarkdown.indexOf(excerpt, index + excerpt.length)) {
    const start = index === 0 ? 0 : cvMarkdown.lastIndexOf("\n", index - 1) + 1;
    const end = cvMarkdown.indexOf("\n", index + excerpt.length);
    if (!negative.test(tokens(cvMarkdown.slice(start, end === -1 ? undefined : end)))) return true;
  }
  return false;
}
