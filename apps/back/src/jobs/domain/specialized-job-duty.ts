export type RoleFamily = "data-engineering" | "product-design";

const DATA_ENGINEERING_TARGET = /\b(?:data engineer(?:ing)?|ingenieure? (?:(?:de|des|en) )?donnees|ingenierie (?:(?:de|des) )?donnees)\b/u;
const PRODUCT_DESIGN_TARGET = /\b(?:product designer|product design|designer produit|design produit|ux(?: ui)? designer|designer (?:ux|ui ux))\b/u;

const DATA_ACTION =
  /^(?:vous (?:allez |devrez )?|you (?:will|must) )?(?:construire|concevoir|creer|developper|orchestrer|ingerer|transformer|optimiser|maintenir|introduire|fiabiliser|integrer|automatiser|normaliser|charger|modeliser|implementer|build|design|develop|ingest|orchestrate|transform|optimi[sz]e|maintain|implement)\b/u;
const DATA_OBJECT =
  /\b(?:traitements? d ingestion|ingestions? des? donnees|entrepots? (?:de |des?)?donnees|data warehouses?|model(?:es|s)? (?:de donnees|sql)|workflows? airflow|transformations? (?:sql|dbt)|sql transformations?|traitements?(?: [a-z]+){0,4} bigquery|imports? python|tests?(?: [a-z]+){0,3} dbt|flux etl|etl flows?|orchestration etl|data ingestion)\b/gu;

const DESIGN_ACTION =
  /^(?:vous (?:allez |devrez )?|you (?:will|must) )?(?:conduire|mener|concevoir|refondre|prototyper|tester|iterer|enrichir|observer|ameliorer|identifier|documenter|interroger|auditer|cartographier|valider|conduct|design|prototype|test|review|improve|document|interview|audit|map)\b/u;
const DESIGN_OBJECT =
  /\b(?:recherche utilisateurs?|entretiens? utilisateurs?|tests? d utilisabilite|tests? utilisateurs?|design systems?|systemes? de design|user research|user interviews?|usability tests?|prototyper(?: [a-z]+){0,5} figma|parcours(?: [a-z]+){0,4} (?:saas|utilisateurs?)|navigation clavier|keyboard navigation|observer des utilisateurs?)\b/gu;
const PIPELINE = /\bpipelines?\b/u;
const PIPELINE_DATA_CONTEXT = /\b(?:python|airflow|dbt|bigquery|etl|(?:de |d )?(?:ingestion|collecte|donnees))\b/u;
const PIPELINE_SALES_CONTEXT = /\b(?:prospection|prospects?|lead generation|sales funnel|pipeline commercial|commerciale|crm|vente)\b/u;
const GENERIC_DESIGN_OBJECT = /\b(?:prototypes?|ecrans?|maquett(?:e|es|age))\b/u;
const DESIGN_DIGITAL_CONTEXT = /\b(?:figma|interfaces?|parcours|usabilite|utilisateurs?|ux|ui|applications? (?:web|mobile)|produits? numeriques?)\b/u;
const PHYSICAL_DESIGN_CONTEXT = /\b(?:mecaniques?|fabrication|usinage|imprimante 3d|catia|solidworks|cao|cad)\b/u;
const OUT_OF_SCOPE =
  /\b(?:exclusivement|uniquement) (?:la )?(?:vente|prospection|televente|montage video|paie|saisie manuelle)\b/u;
const NEGATION = /(?:^| )(?:pas (?:de|d)|aucun(?:e|es|s)?|sans|no|not|without)(?=$| )/u;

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

/** Scope a negation until an explicit contrast rather than counting preceding words. */
export function positiveDutySpans(text: string): readonly string[] {
  return normalized(text).split(/\b(?:mais|but|en revanche|however)\b/u)
    .map(arm => {
      const negation = NEGATION.exec(arm);
      return (negation ? arm.slice(0, negation.index) : arm).trim();
    })
    .filter(Boolean);
}

/** Require action plus a specialty object; generic pipelines/prototypes need digital domain context. */
export function hasSpecializedDuty(text: string, family?: RoleFamily): boolean {
  if (OUT_OF_SCOPE.test(normalized(text))) return false;
  return positiveDutySpans(text).some(clause =>
    (family !== "product-design" && DATA_ACTION.test(clause) &&
      ([...clause.matchAll(DATA_OBJECT)].length > 0 ||
        (PIPELINE.test(clause) && PIPELINE_DATA_CONTEXT.test(clause) && !PIPELINE_SALES_CONTEXT.test(clause)))) ||
    (family !== "data-engineering" && DESIGN_ACTION.test(clause) &&
      ([...clause.matchAll(DESIGN_OBJECT)].length > 0 ||
        (GENERIC_DESIGN_OBJECT.test(clause) && DESIGN_DIGITAL_CONTEXT.test(clause) && !PHYSICAL_DESIGN_CONTEXT.test(clause))))
  );
}
