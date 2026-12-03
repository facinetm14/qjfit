import { describesSoftwareWork } from "@jobs/domain/job-description-evidence.js";

const RECRUITMENT_ROLE = /\b(?:recruteur\w*|recruiter\w*|recrutement|recruitment|talent acquisition)\b/u;
const RECRUITMENT_DUTY =
  /\b(?:recrut(?:er|ez|erez|ement)|sourc(?:er|ez|erez|ing)|embauch(?:er|ez|erez|e)|recruit(?:ing|ment)?|hir(?:e|ing)|(?:recherch\w*|look(?:ing)? for)\s+(?:(?:des|les|de|du|un|une|a|the)\s+)?(?:profils?|talents?|candidat\w*|developpeu\w*|developers?|ingenieurs?|engineers?))\b/u;
const SENIORITY_WORDS = new Set(["senior", "junior", "lead", "staff", "principal", "confirme"]);

function normalize(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function words(text: string): readonly string[] {
  return normalize(text).replace(/\bback[- ]end\b/g, "backend").match(/[a-z0-9]+/g) ?? [];
}

export function isRecruitmentRole(title: string): boolean {
  return RECRUITMENT_ROLE.test(normalize(title));
}

export function withoutRecruitmentDuty(clause: string): string {
  const normalized = normalize(clause);
  const recruitment = normalized.search(RECRUITMENT_DUTY);
  if (recruitment === -1) return clause;

  // Keep a separate duty before the conjunction, such as “maintain APIs and recruit developers”.
  return normalized.slice(0, recruitment).match(/^(.+?)\s+(?:et|and)\s+$/u)?.[1] ?? "";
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
  if (roleWords.includes("backend") && clauseWords.includes("api") && describesSoftwareWork(clause)) {
    return true;
  }

  // The shared stem covers spellings such as “développer” and “developer”
  // while keeping the stack itself separate from the work being described.
  return roleWords.some((roleWord) =>
    clauseWords.some((word) => word === roleWord ||
      (roleWord.length >= 6 && word.startsWith(roleWord.slice(0, 6)))),
  );
}
