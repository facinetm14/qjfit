const DEFAULT_DESCRIPTION_BUDGET = 2_000;

type Kind = "essential" | "duty" | "requirement" | "other";
type Section = "essential" | "duty" | "requirement" | "optional";

const PRIORITY: Readonly<Record<Kind, number>> = {
  essential: 0,
  duty: 1,
  requirement: 2,
  other: 3,
};

const HEADINGS: readonly [Section, RegExp][] = [
  ["essential", /^(?:prérequis (?:indispensables?|obligatoires?)|exigences (?:impératives?|éliminatoires?|obligatoires?)|mandatory requirements?|must[- ]haves?)\s*[:：]?\s*$/iu],
  ["duty", /^(?:(?:vos |les )?missions?(?: principales?)?|(?:vos |les )?responsabilités?|activités|(?:key )?duties|responsibilities)\s*[:：]?\s*$/iu],
  ["requirement", /^(?:(?:votre )?profil(?: recherché)?|prérequis|exigences|compétences requises|requirements|qualifications)\s*[:：]?\s*$/iu],
  ["optional", /^(?:atouts?|un plus|facultati(?:f|fs|ves?)|souhait(?:é|és|ée|ées)|nice[- ]to[- ]have|preferred(?: qualifications)?)\s*[:：]?\s*$/iu],
];
const OTHER_HEADING = /^(?:à propos|notre entreprise|notre mission|candidature|avantages|salaires?|rémunération|localisation|about us|company|benefits|compensation|location)\s*[:：]/iu;
const EXPLICIT_REQUIRED =
  /(?:^|[^\p{L}])(?:obligatoires?|indispensables?|impérati(?:f|fs|ves?)|éliminatoires?|exig(?:é|és|ée|ées)|requis(?:es?|e)?|must(?: have)?|mandatory|required|non[- ]negotiable)(?=$|[^\p{L}])/iu;
const NEGATED_REQUIRED = /(?:pas (?:strictement )?(?:d'exigence|obligatoire|indispensable|requis)|non (?:obligatoire|exigé|requis)|not (?:strictly )?required|no requirement|not mandatory)(?=$|[^\p{L}])/iu;
const OPTIONAL = /(?:^|[^\p{L}])(?:facultati(?:f|fs|ves?)|souhait(?:é|és|ée|ées)|appréci(?:é|és|ée|ées)|un (?:vrai )?plus|atout|nice[- ]to[- ]have|optional|preferred|a plus)(?=$|[^\p{L}])/iu;
const DUTY = /^(?:vous (?:assurerez|développerez|piloterez|concevrez|serez chargé)|votre mission|you will|you['’]ll|développer|concevoir|maintenir|piloter|réaliser|assurer)(?=$|[^\p{L}])/iu;
const CONTINUATION = /^(?:ou|or|alternativement|à défaut|sauf|sous réserve|à condition|si|provided|unless|alternatively|à partir de|cependant|however)(?=$|[^\p{L}])/iu;

interface Group {
  readonly index: number;
  readonly kind: Kind;
  text: string;
}

export interface JobDescriptionContext {
  readonly text: string;
  /** A non-zero value means the caller must not claim exhaustive coverage. */
  readonly omittedEssentialGroups: number;
}

function headingFor(raw: string): Section | undefined {
  return HEADINGS.find(([, pattern]) => pattern.test(raw))?.[0];
}

/**
 * For long descriptions, reserve the budget for intact requirements and duties.
 * Never trim the end of a chosen requirement to fit: that can discard an
 * exception and silently make the requirement stricter. Preserve source order
 * when assembling the selected excerpts.
 */
export function buildJobDescriptionContext(
  description: string,
  maximumChars = DEFAULT_DESCRIPTION_BUDGET,
): JobDescriptionContext {
  const capacity = Number.isFinite(maximumChars) ? Math.max(0, Math.floor(maximumChars)) : DEFAULT_DESCRIPTION_BUDGET;
  if (description.length <= capacity) return { text: description, omittedEssentialGroups: 0 };

  const groups: Group[] = [];
  let section: Section | undefined;
  let sectionLabel = "";
  let previous: Group | undefined;
  const lines = description.split(/\r\n?|\n/u);
  for (const raw of lines) {
    const line = raw.trim().replace(/^[-*•]\s+/u, "");
    if (line.length === 0) continue;
    const colon = line.search(/[:：]/u);
    const heading = headingFor(colon < 0 ? line : line.slice(0, colon));
    if (heading) {
      section = heading;
      sectionLabel = (colon < 0 ? line : line.slice(0, colon)).trim();
      previous = undefined;
    } else if (OTHER_HEADING.test(line)) {
      section = undefined;
      sectionLabel = "";
      previous = undefined;
    }
    const content = heading ? (colon < 0 ? "" : line.slice(colon + 1).trim()) : line;
    if (content.length === 0) continue;
    for (const sentence of content.split(/(?<=[.!?])\s+(?=[\p{Lu}])/u)) {
      if (previous && previous.kind !== "other" && CONTINUATION.test(sentence)) {
        previous.text += "\n" + sentence;
        continue;
      }

      // A general "requirements" heading is not an explicit knockout label.
      // Within a mandatory heading, individual disclaimed items can still be optional.
      const clauses = sentence.split(/[,;]|\s+(?:mais|but)\s+/iu);
      const positiveRequirement = clauses.some(clause => EXPLICIT_REQUIRED.test(clause) && !NEGATED_REQUIRED.test(clause));
      const optional = !positiveRequirement && (NEGATED_REQUIRED.test(sentence) || OPTIONAL.test(sentence));
      const kind: Kind = optional
        ? "other"
        : (positiveRequirement || section === "essential")
          ? "essential"
          : (section === "duty" || DUTY.test(sentence))
            ? "duty"
            : section === "requirement" ? "requirement" : "other";
      const text = sectionLabel && kind !== "other" ? sectionLabel + " : " + sentence : sentence;
      previous = { index: groups.length, kind, text };
      groups.push(previous);
    }
  }

  const selected: Group[] = [];
  let remaining = capacity;
  let omittedEssentialGroups = 0;
  for (const group of [...groups].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.index - b.index)) {
    const cost = group.text.length + (selected.length > 0 ? 1 : 0);
    if (cost > remaining) {
      if (group.kind === "essential" || group.kind === "duty") omittedEssentialGroups += 1;
      continue;
    }
    selected.push(group);
    remaining -= cost;
  }
  return {
    text: selected.sort((a, b) => a.index - b.index).map(group => group.text).join("\n"),
    omittedEssentialGroups,
  };
}
