import {
  documentedRoleExperience,
  type CvExperienceEvidence,
  type ExperienceKind,
  type RoleExperience,
} from "./documented-role-experience.js";

type RoleFamily =
  | "backend" | "frontend" | "fullstack" | "software"
  | "data-engineering" | "data-science" | "data-analysis"
  | "design" | "devops" | "qa";

const ROLE_FAMILIES: readonly [RoleFamily, RegExp][] = [
  ["data-engineering", /\b(?:data engineer(?:ing)?|ingenieur(?:eure)?(?:rie)? (?:de |des?|en )?donnees|etl engineer)\b/u],
  ["data-science", /\b(?:data scien(?:tist|ce)|machine learning engineer|ingenieur(?:eure)? machine learning)\b/u],
  ["data-analysis", /\b(?:data analys(?:t|is)|analystes? (?:de |des?)?donnees)\b/u],
  ["design", /\b(?:product design(?:er)?|ux(?: ui)? designer|designer (?:ux|produit)|design produit)\b/u],
  ["devops", /\b(?:dev ?ops|(?:site reliability|platform) engineer|ingenieur(?:eure)? plateforme|sre)\b/u],
  ["qa", /\b(?:qa engineer|quality assurance|test engineer|ingenieur(?:eure)? (?:qa|test|qualite logiciel))\b/u],
  ["fullstack", /\b(?:full ?stack)\b/u],
  ["backend", /\b(?:back ?end|developpement d api)\b/u],
  ["frontend", /\b(?:front ?end)\b/u],
  ["software", /\b(?:software (?:engineer|developer)|ingenieur(?:eure)? logiciel|developpeu(?:r|se) logiciel|developpement logiciel)\b/u],
];

const ADJACENT: Readonly<Record<RoleFamily, readonly RoleFamily[]>> = {
  backend: ["fullstack", "software", "devops", "qa", "data-engineering"],
  frontend: ["fullstack", "software", "design", "qa"],
  fullstack: ["backend", "frontend", "software", "devops", "qa"],
  software: ["backend", "frontend", "fullstack", "devops", "qa", "data-engineering"],
  "data-engineering": ["data-science", "data-analysis", "backend", "devops", "software"],
  "data-science": ["data-engineering", "data-analysis"],
  "data-analysis": ["data-engineering", "data-science"],
  design: ["frontend"],
  devops: ["software", "backend", "data-engineering"],
  qa: ["frontend", "backend", "software"],
};

const PROFESSIONAL_HEADING = /^(?:experiences?(?: professionnelles?)?|parcours professionnel|emploi|professional experience|employment|work (?:history|experience))$/u;
const PROJECT_HEADING = /^(?:projets?(?: personnels?| independants?| scolaires?)?|(?:personal|side|school) projects?|open source projects?|projects?)$/u;
const OTHER_HEADING = /^(?:competences|skills|formation(?:s)?|diplomes|education|langues|languages|certifications|resume|summary|profil|about)$/u;
const APPRENTICESHIP = /\b(?:alternance|alternant(?:e)?|apprentissage|apprenti(?:e)?|apprenticeship|apprentice|contrat de professionnalisation|work study)\b/u;
const EMPLOYMENT = /\b(?:cdi|cdd|freelance|salari(?:e|ee)|emploi|consultant(?:e)?|stage|stagiaire|internship|intern|employee|employed)\b/u;
const PERSONAL_PROJECT = /\b(?:projet personnel|side project|personal project|projet scolaire|school project|projet d ecole)\b/u;

const MONTH = "(?:\\d{4}-\\d{2}|\\d{1,2}/\\d{4}|\\p{L}{3,12}\\.?\\s+\\d{4})";
const PERIOD = new RegExp(
  MONTH + "(?:\\s+(?:[-–—à]|au|to|jusqu['’]à)\\s+|\\s*[–—]\\s*)(?:" + MONTH +
    "|présent|present|current|en cours|aujourd['’]hui|à ce jour)(?![\\p{L}\\p{N}])",
  "iu",
);
const DURATION = /(?:^|(?<![\p{L}\p{N}-]))(\d{1,2}\s*(?:ans?|années?|years?)(?:\s*(?:et|and)?\s*\d{1,2}\s*(?:mois|months?))?|\d{1,3}\s*(?:mois|months?))(?![\p{L}\p{N}-])/iu;

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function roleFamily(line: string): RoleFamily | undefined {
  const clean = normalized(line);
  return ROLE_FAMILIES.find(([, pattern]) => pattern.test(clean))?.[0];
}

/**
 * A deliberately small extractor for clean CV blocks. Prefer unknown over
 * inventing a date or interpreting a technology keyword as an occupation.
 * Marked project sections are never counted as professional experience.
 */
export function extractExperienceEvidence(
  cvMarkdown: string,
  evaluatedTarget: string | null,
): readonly CvExperienceEvidence[] {
  const target = evaluatedTarget ? roleFamily(evaluatedTarget) : undefined;
  if (!target) return [];
  const lines = cvMarkdown.match(/[^\r\n]*(?:\r\n|\r|\n|$)/gu) ?? [];
  const entries: CvExperienceEvidence[] = [];
  let section: "professional" | "personal" | undefined;
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    const clean = normalized(line);
    if (PROFESSIONAL_HEADING.test(clean)) { section = "professional"; continue; }
    if (PROJECT_HEADING.test(clean)) { section = "personal"; continue; }
    if (OTHER_HEADING.test(clean)) { section = undefined; continue; }

    const family = roleFamily(line);
    if (!family) continue;
    const relation = target === family ? "direct" : ADJACENT[target].includes(family) ? "adjacent" : "unrelated";
    if (relation === "unrelated") continue;
    const next = lines[index + 1] ?? "";
    const nextHasOwnRoleOrHeading = Boolean(roleFamily(next)) ||
      [PROFESSIONAL_HEADING, PROJECT_HEADING, OTHER_HEADING].some(heading => heading.test(normalized(next)));
    const block = rawLine + (!nextHasOwnRoleOrHeading ? next : "");
    const marker = normalized(block);
    const kind: ExperienceKind = section === "personal" || PERSONAL_PROJECT.test(marker)
      ? "personal-project"
      : APPRENTICESHIP.test(marker)
        ? "apprenticeship"
        : section === "professional" || EMPLOYMENT.test(marker)
          ? "employment" : "unknown";
    if (kind === "unknown") continue;
    const periodQuote = PERIOD.exec(block)?.[0] ?? DURATION.exec(block)?.[1];
    if (kind !== "personal-project" && !periodQuote) continue;
    entries.push({
      kind, relation, entryQuote: block, roleQuote: line,
      ...(periodQuote ? { periodQuote } : {}),
    });
  }
  return entries;
}

export function evaluateCvRoleExperience(
  cvMarkdown: string,
  target: string | null,
  now: Date,
): RoleExperience {
  const asOfMonth = now.toISOString().slice(0, 7);
  return documentedRoleExperience(cvMarkdown, extractExperienceEvidence(cvMarkdown, target), asOfMonth);
}
