import { hasSpecializedDuty, type RoleFamily } from "./specialized-job-duty.js";

const DUTY_SECTION =
  /^(?:(?:vos |votre |les )?(?:principales? )?(?:missions?|responsabilit[eé]s|activit[eé]s)(?: principales?)?(?: sera| seront)?|(?:key )?(?:duties|responsibilities))\s*(?::|$)/iu;
const REQUIREMENT_SECTION =
  /^(?:(?:votre )?profil(?: recherch[eé])?|exigences|comp[eé]tences(?: requises)?|(?:key )?(?:requirements|qualifications))\s*(?::|$)/iu;
const OTHER_HEADING = /^[\p{L}][\p{L}\p{M}\s'’/-]*:/u;
const EMPLOYER_MISSION = /^(?:notre mission|la mission (?:de |d['’]))\b/iu;
const POSTING_METADATA =
  /^(?:salaires?|r[eé]mun[eé]ration|avantages|salary|compensation|benefits|type de contrat|localisation|lieu de travail|poste bas[eé]|(?:poste |emploi )?(?:en )?(?:cdi|cdd|int[eé]rim)|temps (?:plein|partiel))(?!\p{L})/iu;
const SOFTWARE_WORK =
  /\b(?:develop(?:p(?:er|ez|erez|ement)|ing|ment)?|conce(?:voir|vez|vrez|ption)|design(?:ing)?|implement(?:er|ation|ing)?|maint(?:enir|enez|iendrez|enance|ain|aining)|build(?:ing)?)\b/u;
const DUTY =
  /^(?:vous (?:allez|devrez|serez charg[eé]e?s?|aurez pour mission)|votre mission|you will|you(?:'|’)ll|assurer|analyser|accompagner|coordonner|g[eé]rer|piloter|r[eé]aliser|r[eé]diger|recruter|superviser|analyse|coordinate|deliver|manage|own|recruit|support|write)(?!\p{L})/iu;
const REQUIREMENT =
  /\b(?:requis(?:e|es)?|exig[eé]e?s?|required|ma[iî]tris(?:e|ez)|dipl[oô]m[eé]e?s?|(?:premi[eè]re |ans? d['’])exp[eé]rience|d[eé]butant(?:e)? accept[eé]e?|years? of experience)(?!\p{L})/iu;

export function describesSoftwareWork(text: string): boolean {
  return SOFTWARE_WORK.test(text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""));
}

export function hasDutyLanguage(text: string): boolean {
  return DUTY.test(text) || describesSoftwareWork(text);
}

interface DescriptionEvidence {
  readonly kind: "duty" | "requirement";
  readonly text: string;
}

export function extractJobDescriptionEvidence(description: string, specialty?: RoleFamily): readonly DescriptionEvidence[] {
  const evidence: DescriptionEvidence[] = [];
  let section: DescriptionEvidence["kind"] | null = null;

  for (const fragment of description.split(/[.!?](?=\s|$)|[\n;•]/u)) {
    const line = fragment.trim().replace(/^[-*]\s+/u, "");
    const dutyHeading = line.match(DUTY_SECTION);
    const heading = dutyHeading ?? line.match(REQUIREMENT_SECTION);
    const clause = heading ? line.slice(heading[0].length).trim() : line;
    if (heading) section = dutyHeading ? "duty" : "requirement";
    if (!clause) continue;

    if (POSTING_METADATA.test(clause) || EMPLOYER_MISSION.test(clause) || (!heading && OTHER_HEADING.test(clause))) {
      section = null;
      continue;
    }

    if (section === "requirement" || REQUIREMENT.test(clause)) {
      evidence.push({ kind: "requirement", text: clause });
    } else if (section === "duty" || hasDutyLanguage(clause) || (specialty && hasSpecializedDuty(clause, specialty))) {
      evidence.push({ kind: "duty", text: clause });
    }
  }

  return evidence;
}
