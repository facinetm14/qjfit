const WORK_SECTION =
  /^(?:(?:vos |votre |les )?(?:principales? )?(?:missions?|responsabilit[eé]s|activit[eé]s)(?: principales?)?|(?:votre )?profil(?: recherch[eé])?|exigences|comp[eé]tences(?: requises)?|(?:key )?(?:duties|responsibilities|requirements|qualifications))\s*(?::|$)/iu;
const OTHER_HEADING = /^[\p{L}][\p{L}\p{M}\s'’/-]*:/u;
const EMPLOYER_MISSION = /^(?:notre mission|la mission (?:de |d['’]))\b/iu;
const SOFTWARE_WORK =
  /\b(?:develop(?:p(?:er|ez|erez|ement)|ing|ment)?|conce(?:voir|vez|vrez|ption)|design(?:ing)?|implement(?:er|ation|ing)?|maint(?:enir|enez|iendrez|enance|ain|aining)|build(?:ing)?)\b/u;
const DUTY =
  /^(?:vous (?:allez|devrez|serez charg[eé]e?s?|aurez pour mission)|votre mission|you will|you(?:'|’)ll|assurer|analyser|accompagner|coordonner|g[eé]rer|piloter|r[eé]aliser|r[eé]diger|recruter|superviser|analyse|coordinate|deliver|manage|own|recruit|support|write)(?!\p{L})/iu;
const REQUIREMENT =
  /\b(?:requis(?:e|es)?|exig[eé]e?s?|required|ma[iî]tris(?:e|ez)|dipl[oô]m[eé]e?s?|(?:premi[eè]re |ans? d['’])exp[eé]rience|d[eé]butant(?:e)? accept[eé]e?|years? of experience)(?!\p{L})/iu;

export function describesSoftwareWork(text: string): boolean {
  return SOFTWARE_WORK.test(text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""));
}

export function extractJobDescriptionEvidence(description: string): readonly string[] {
  const evidence: string[] = [];
  let inWorkSection = false;

  for (const fragment of description.split(/[.!?](?=\s|$)|[\n;•]/u)) {
    const clause = fragment.trim().replace(/^[-*]\s+/u, "");
    if (!clause) continue;

    const heading = clause.match(WORK_SECTION);
    if (heading) {
      inWorkSection = true;
      if (clause.slice(heading[0].length).trim()) evidence.push(clause);
      continue;
    }

    if (OTHER_HEADING.test(clause) || EMPLOYER_MISSION.test(clause)) {
      inWorkSection = false;
      continue;
    }

    if (inWorkSection || DUTY.test(clause) || REQUIREMENT.test(clause) || describesSoftwareWork(clause)) {
      evidence.push(clause);
    }
  }

  return evidence;
}
