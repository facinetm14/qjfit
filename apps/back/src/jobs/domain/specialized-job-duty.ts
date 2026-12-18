export type RoleFamily = "data-engineering" | "product-design";

const DATA_ENGINEERING_TARGET = /\b(?:data engineer(?:ing)?|ingenieure? (?:(?:de|des|en) )?donnees|ingenierie (?:(?:de|des) )?donnees)\b/u;
const PRODUCT_DESIGN_TARGET = /\b(?:product designer|product design|designer produit|design produit|ux(?: ui)? designer|designer (?:ux|ui ux))\b/u;

const DATA_ACTION =
  /^(?:vous (?:allez |devrez )?|you (?:will|must) )?(?:construire|concevoir|creer|developper|orchestrer|ingerer|transformer|optimiser|maintenir|introduire|fiabiliser|integrer|automatiser|normaliser|charger|modeliser|implementer|build|design|develop|ingest|orchestrate|transform|optimi[sz]e|maintain|implement)\b/u;
const DATA_OBJECT =
  /\b(?:pipelines?|traitements? d ingestion|ingestions? des? donnees|entrepots? (?:de |des?)?donnees|data warehouses?|model(?:es|s)? (?:de donnees|sql)|workflows? airflow|transformations? (?:sql|dbt)|sql transformations?|traitements?(?: [a-z]+){0,4} bigquery|imports? python|tests?(?: [a-z]+){0,3} dbt|flux etl|etl flows?|orchestration etl|data ingestion)\b/gu;

const DESIGN_ACTION =
  /^(?:vous (?:allez |devrez )?|you (?:will|must) )?(?:conduire|mener|concevoir|refondre|prototyper|tester|iterer|enrichir|observer|ameliorer|identifier|documenter|interroger|auditer|cartographier|valider|conduct|design|prototype|test|review|improve|document|interview|audit|map)\b/u;
const DESIGN_OBJECT =
  /\b(?:recherche utilisateurs?|entretiens? utilisateurs?|tests? d utilisabilite|tests? utilisateurs?|design systems?|systemes? de design|user research|user interviews?|usability tests?|prototypes?|prototyper(?: [a-z]+){0,5} figma|maquett(?:e|es|age)|parcours(?: [a-z]+){0,4} (?:saas|utilisateurs?)|navigation clavier|keyboard navigation|concevoir des ecrans|observer des utilisateurs?)\b/gu;
const OUT_OF_SCOPE =
  /\b(?:exclusivement|uniquement) (?:la )?(?:vente|prospection|televente|montage video|paie|saisie manuelle)\b/u;
const NEGATED_PREFIX = /(?:^| )(?:pas (?:de|d)|aucun(?:e|es|s)?|sans|no|not|without)(?: [a-z]+){0,7} $/u;

function normalized(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function evidenceFamilyForTarget(title: string): RoleFamily | null {
  const clean = normalized(title);
  if (DATA_ENGINEERING_TARGET.test(clean)) return "data-engineering";
  if (PRODUCT_DESIGN_TARGET.test(clean)) return "product-design";
  return null;
}

function hasActiveObject(clause: string, objects: RegExp): boolean {
  for (const arm of clause.split(/\b(?:mais|puis|but|then|instead)\b/u)) {
    for (const match of arm.matchAll(objects)) {
      const prefix = arm.slice(Math.max(0, (match.index ?? 0) - 70), match.index);
      if (!NEGATED_PREFIX.test(prefix)) return true;
    }
  }
  return false;
}

/** Occupation evidence uses an action and a domain-specific object, not a title or a technology mention alone. */
export function hasSpecializedDuty(text: string, family?: RoleFamily): boolean {
  const clause = normalized(text);
  if (OUT_OF_SCOPE.test(clause)) return false;
  return (family !== "product-design" && DATA_ACTION.test(clause) && hasActiveObject(clause, DATA_OBJECT)) ||
    (family !== "data-engineering" && DESIGN_ACTION.test(clause) && hasActiveObject(clause, DESIGN_OBJECT));
}
