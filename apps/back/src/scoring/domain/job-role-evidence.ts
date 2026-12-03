import { describesSoftwareWork, hasDutyLanguage } from "@jobs/domain/job-description-evidence.js";

const RECRUITMENT_ROLE = /\b(?:recruteur\w*|recruiter\w*|recrutement|recruitment|talent acquisition)\b/u;
const RECRUITMENT_DUTY =
  /\b(?:recrut(?:er|ez|erez|ement)|sourc(?:er|ez|erez|ing)|embauch(?:er|ez|erez|e)|recruit(?:ing|ment)?|hir(?:e|ing)|interview(?:ing|s)?|entretiens? (?:d['’]embauche|de recrutement|techniques?))\b/u;
const CANDIDATE_ACTION =
  /\b(?:recherch\w*|evalu\w*|(?:pre)?selectionn\w*|look(?:ing)? for|screen(?:ing)?)\s+(?:(?:des|les|de|du|un|une|a|the)\s+)?(?:profils?|talents?|candidat\w*|developpeu\w*|developers?|ingenieurs?|engineers?)\b/u;
const BACKEND_WORK_WORDS = new Set(["backend", "api", "apis"]);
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

function describesRecruitment(text: string): boolean {
  const normalized = normalize(text);
  return RECRUITMENT_DUTY.test(normalized) || CANDIDATE_ACTION.test(normalized);
}

export function withoutRecruitmentDuty(clause: string): string {
  if (!describesRecruitment(clause)) return clause;

  // Keep independent work on either side of recruiting without reusing the candidates' skills.
  return clause
    .split(/\s+(?:et|and)\s+/iu)
    .filter((duty) => !describesRecruitment(duty) && hasDutyLanguage(duty))
    .join(" ");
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
  if (roleWords.includes("backend")) {
    return clauseWords.some((word) => BACKEND_WORK_WORDS.has(word)) && describesSoftwareWork(clause);
  }

  // The shared stem covers spellings such as “développer” and “developer”
  // while keeping the stack itself separate from the work being described.
  return roleWords.some((roleWord) =>
    clauseWords.some((word) => word === roleWord ||
      (roleWord.length >= 6 && word.startsWith(roleWord.slice(0, 6)))),
  );
}
