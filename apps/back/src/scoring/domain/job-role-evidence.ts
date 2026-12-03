const WORK_OR_REQUIREMENT =
  /\b(?:missions?|responsabilit[eé]s|responsibilities|requirements?|required|comp[eé]tences|exp[eé]rience|ma[iî]tris(?:e|ez)|vous (?:allez|devrez|serez charg[eé])|you will|you(?:'|’)ll)\b/iu;
const SOFTWARE_WORK =
  /\b(?:develop(?:p(?:er|ez|erez|ement)|ing|ment)?|conce(?:voir|vez|vrez|ption)|design(?:ing)?|implement(?:er|ation|ing)?|maint(?:enir|enez|iendrez|enance|ain|aining)|build(?:ing)?)\b/u;
const RECRUITED_PROFILES =
  /\b(?:recrut\w*|recherch\w*|sourc\w*|embauch\w*|recruit\w*|hir(?:e|es|ing)|look(?:ing)? for)\s+(?:(?:des|les|de|du|un|une|for|a|the)\s+)?(?:profils?|talents?|candidat\w*|candidates?|d[eé]veloppeu\w*|developers?|ing[eé]nieurs?|engineers?)\b/iu;
const SENIORITY_WORDS = new Set(["senior", "junior", "lead", "staff", "principal", "confirme"]);

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function words(text: string): readonly string[] {
  return normalize(text).replace(/\bback[- ]end\b/g, "backend").match(/[a-z0-9]+/g) ?? [];
}

export function extractJobRoleEvidence(description: string): readonly string[] {
  return description
    .split(/[.!?](?=\s|$)|[\n;•]/u)
    .filter(
      (clause) => !RECRUITED_PROFILES.test(clause) &&
        (WORK_OR_REQUIREMENT.test(clause) || SOFTWARE_WORK.test(normalize(clause))),
    );
}

export function matchesRoleEvidence(
  targetRole: string,
  techStack: readonly string[],
  clause: string,
): boolean {
  const techWords = new Set(techStack.flatMap(words));
  const roleWords = words(targetRole).filter(
    (word) => word.length >= 4 && !techWords.has(word) && !SENIORITY_WORDS.has(word),
  );
  const clauseWords = words(clause);
  if (roleWords.includes("backend") && clauseWords.includes("api") && SOFTWARE_WORK.test(normalize(clause))) {
    return true;
  }

  // The shared stem covers spellings such as “développer” and “developer”
  // while keeping the stack itself separate from the work being described.
  return roleWords.some((roleWord) =>
    clauseWords.some((word) => word === roleWord ||
      (roleWord.length >= 6 && word.startsWith(roleWord.slice(0, 6)))),
  );
}
