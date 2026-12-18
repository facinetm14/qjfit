export type RoleFamily = "data-engineering" | "product-design" | "backend";

const BACKEND_TARGET = /\b(?:back ?end|developpeu(?:r|se) (?:serveur|cote serveur)|server side (?:engineer|developer))\b/u;
const BACKEND_ACTION = /^(?:(?:vous (?:allez|devrez)|you (?:will|must)) )?(?:developper|developpez|concevoir|implementer|mettre en (?:oeuvre|œuvre)|maintenir|maintenez|construire|creer|corriger|fiabiliser|integrer|revoir|optimiser|diagnostiquer|build|design|develop|implement|maintain|improve|fix|debug|optimi[sz]e|integrate)\b/u;
const BACKEND_TEST_ACTION = /^(?:(?:vous (?:allez|devrez)|you (?:will|must)) )?(?:ecrire|rediger|automatiser|write|automate) (?:les |des |the )?(?:tests?(?: (?:de contrat|d integration|contract|integration))?|contract tests?|integration tests?)\b/u;
const BACKEND_API_OBJECT = /\b(?:(?:des|les|une?|l|the|our|an?|nos|vos|existing|new|partner|public|internal) (?:api|apis|endpoints?|routes? (?:http|rest))|(?:api|apis) (?:rest|soap|graphql|http|grpc)|endpoints? (?:http|rest|graphql))\b/u;
const SERVER_OBJECT = /\b(?:services? (?:back ?end|cote serveur|rest|applicatifs?|fastify|nestjs|django|express|spring)|back ?end (?:services?|applications?)|server side (?:services?|applications?)|authentication (?:flows?|middleware))\b/u;
const SERVICE_APPLICATION = /\b(?:services?|applications?)\b/u;
const APPLICATION_STACK = /\b(?:fastify|nestjs|django|flask|rails|express|laravel|spring boot|postgres(?:ql)?|mariadb|mysql)\b/u;
const QUERY_OBJECT = /\b(?:requetes?|queries|query plans?)\b/u;
const QUERY_CONTEXT = /\b(?:lentes?|slow|latence|latency|sql|postgres(?:ql)?|mariadb|mysql|plans? d execution|execution plans?)\b/u;
const AUTH_OBJECT = /\b(?:authentification|authentication|jetons? de session|session tokens?)\b/u;
const AUTH_CONTEXT = /\b(?:cote serveur|server side|middleware|api|backend|jwt|oauth|openid connect|session tokens?|jetons? de session)\b/u;
const INFRA_ONLY = /\b(?:ci cd|pipelines? de deploiement|serveurs? (?:linux|windows)|infrastructure(?:s)?|cluster(?:s)? kubernetes)\b/u;
const BACKEND_CLAUSE_EXCLUSIONS = /\b(?:equipes? api|api teams?|licences? api|uniquement (?:les )?tests? (?:playwright|d interface))\b/u;
const BACKEND_EXCLUSIVE_NON_PRODUCT = /\b(?:exclusivement|uniquement|only) (?:du |de la |la |le |tests? de )?(?:qa|assurance qualite|quality assurance|devops|ci cd|administration systeme|ios|android|televente|vente)\b/u;

export function explicitlyExcludesBackendWork(text: string): boolean {
  return BACKEND_EXCLUSIVE_NON_PRODUCT.test(normalized(text));
}

function hasBackendDuty(clause: string): boolean {
  if (BACKEND_CLAUSE_EXCLUSIONS.test(clause)) return false;
  const api = BACKEND_API_OBJECT.test(clause);
  if (BACKEND_TEST_ACTION.test(clause)) return api || SERVER_OBJECT.test(clause);
  if (!BACKEND_ACTION.test(clause)) return false;

  if (INFRA_ONLY.test(clause)) return false;
  if (api || SERVER_OBJECT.test(clause)) return true;
  return (
    (SERVICE_APPLICATION.test(clause) && APPLICATION_STACK.test(clause)) ||
    (QUERY_OBJECT.test(clause) && QUERY_CONTEXT.test(clause)) ||
    (AUTH_OBJECT.test(clause) && AUTH_CONTEXT.test(clause))
  );
}

const DATA_ENGINEERING_TARGET = /\b(?:data engineer(?:ing)?|ingenieure? (?:(?:de|des|en) )?donnees|ingenierie (?:(?:de|des) )?donnees)\b/u;
const PRODUCT_DESIGN_TARGET = /\b(?:product designer|product design|designer produit|design produit|ux(?: ui)? designer|designer (?:ux|ui ux))\b/u;

const DATA_ACTION =
  /^(?:vous (?:allez |devrez )?|you (?:will|must) )?(?:construire|concevoir|creer|developper|orchestrer|ingerer|transformer|optimiser|maintenir|introduire|fiabiliser|integrer|automatiser|normaliser|charger|modeliser|implementer|build|design|develop|ingest|orchestrate|transform|optimi[sz]e|maintain|implement)\b/u;
const DATA_OBJECT =
  /\b(?:traitements? d ingestion|ingestions? des? donnees|entrepots? (?:de |des?)?donnees|data warehouses?|model(?:es|s)? (?:de donnees|sql)|workflows? airflow|transformations? (?:sql|dbt)|sql transformations?|traitements?(?: [a-z]+){0,4} bigquery|tests?(?: [a-z]+){0,3} dbt|flux etl|etl flows?|orchestration etl|data ingestion)\b/gu;

const DESIGN_ACTION =
  /^(?:vous (?:allez |devrez )?|you (?:will|must) )?(?:conduire|mener|concevoir|refondre|prototyper|tester|iterer|enrichir|observer|ameliorer|identifier|documenter|interroger|auditer|cartographier|valider|conduct|design|prototype|test|review|improve|document|interview|audit|map)\b/u;
const DESIGN_OBJECT =
  /\b(?:recherche utilisateurs?|entretiens? utilisateurs?|tests? d utilisabilite|tests? utilisateurs?|design systems?|systemes? de design|user research|user interviews?|usability tests?|prototyper(?: [a-z]+){0,5} figma|parcours(?: [a-z]+){0,4} (?:saas|utilisateurs?)|navigation clavier|keyboard navigation|observer des utilisateurs?)\b/gu;
const PIPELINE = /\bpipelines?\b/u;
const PIPELINE_DATA_CONTEXT = /\b(?:airflow|dbt|bigquery|etl|(?:de |d )?(?:ingestion|collecte|donnees))\b/u;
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
  if (BACKEND_TARGET.test(clean)) return "backend";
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
  if (family === "backend") return positiveDutySpans(text).some(hasBackendDuty);
  return positiveDutySpans(text).some(clause =>
    (family !== "product-design" && DATA_ACTION.test(clause) &&
      ([...clause.matchAll(DATA_OBJECT)].length > 0 ||
        (PIPELINE.test(clause) && PIPELINE_DATA_CONTEXT.test(clause) && !PIPELINE_SALES_CONTEXT.test(clause)))) ||
    (family !== "data-engineering" && DESIGN_ACTION.test(clause) &&
      ([...clause.matchAll(DESIGN_OBJECT)].length > 0 ||
        (GENERIC_DESIGN_OBJECT.test(clause) && DESIGN_DIGITAL_CONTEXT.test(clause) && !PHYSICAL_DESIGN_CONTEXT.test(clause))))
  );
}
