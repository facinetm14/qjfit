export type RoleFamily = "data-engineering" | "product-design" | "backend";

// An exact-title fallback may admit terse postings that list only requirements.
// Check the entire original text, not the evidence extractor's lossy output.
const SHORT_REQUIRED_SKILLS = /^[\w+#][\w+#.-]*(?:\s*(?:[,/]|\bet\b|\band\b)\s*[\w+#][\w+#.-]*)*\s+(?:requis(?:es?)?|required)$/iu;
const SHORT_REQUIRED_EXPERIENCE = /^(?:(?:au moins|minimum|at least)\s+)?(?:\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|one|two|three|four|five)\s+(?:(?:ans?|annees?)\s+d\s*['’]\s*experience|years?\s+of\s+experience)(?:\s+(?:minimum|requis(?:e|es|s)?|required))?$/iu;
const REQUIREMENT_HEADING = /^(?:profil(?: recherche)?|exigences|competences requises|requirements|qualifications)\s*:\s*/iu;

export function statesOnlyShortRequirements(text: string): boolean {
  const clean = text.normalize("NFD").replace(/\p{M}/gu, "");
  const statements = clean.split(/[.!?](?=\s|$)|[\n;•]/u)
    .map(line => line.trim().replace(/^[-*]\s+/u, "").replace(REQUIREMENT_HEADING, "").trim())
    .filter(Boolean);
  return statements.length > 0 && statements.every(statement =>
    SHORT_REQUIRED_SKILLS.test(statement) || SHORT_REQUIRED_EXPERIENCE.test(statement)
  );
}

const BACKEND_TARGET = /\b(?:back ?end|developpeu(?:r|se) (?:serveur|cote serveur)|server side (?:engineer|developer))\b/u;
const BACKEND_ACTION = /^(?:(?:vous(?: allez| devrez)?|you (?:will|must)) )?(?:developp(?:er|ez|erez)|conce(?:voir|vez|vrez)|implement(?:er|ez|erez)|(?:mettrez?|mettez) en (?:oeuvre|œuvre)|maint(?:enir|enez|iendrez)|construire|creer|corriger|fiabiliser|integrer|revoir|optimiser|diagnostiquer|build|design|develop|implement|maintain|improve|fix|debug|optimi[sz]e|integrate)\b/u;
const BACKEND_NOMINAL_DUTY = /^(?:migration|developpement|maintenance|conception|implement(?:ation|ing)|refonte)(?: (?:des|de|d|du|of|the|nos|les|une)){0,2} (?:api(?:s)?(?: (?:internes?|rest|soap|graphql|http|grpc))?|endpoints? (?:http|rest|graphql)|services? (?:backend|back end|cote serveur))\b/u;
const API_OBJECT_AT_START = /^(?:(?:les|des|du|un|une|l|the|our|an?|nos|vos|existing|new|partner|public|internal) ){0,3}(?:api|apis|endpoints?|routes? (?:http|rest))\b/u;
const SEPARATE_BACKEND_ACTION = /\b(?:et|and|puis|then) (?=(?:developper|maintenir|construire|optimiser|fiabiliser|corriger|ecrire|implementer|fix|write|build|maintain|develop|implement)\b)/u;
const BACKEND_QUERY_ACTION = /^(?:diagnostiquer|optimiser|revoir|corriger|ameliorer|debug|optimi[sz]e|diagnose|fix|tune)\b/u;
const CLIENT_APPLICATION = /\b(?:client applications?|applications? clientes?|applications? frontend|frontend applications?)\b/u;
const SERVER_OBJECT = /\b(?:services? (?:back ?end|cote serveur|rest|fastify|nestjs|django|express|spring)|back ?end (?:services?|applications?)|server side (?:services?|applications?)|authentication (?:flows?|middleware))\b/u;
const SERVICE_APPLICATION = /\b(?:services?|applications?)\b/u;
const APPLICATION_STACK = /\b(?:fastify|nestjs|django|flask|rails|express|laravel|spring boot|postgres(?:ql)?|mariadb|mysql)\b/u;
const QUERY_OBJECT = /\b(?:requetes?|queries|query plans?)\b/u;
const QUERY_CONTEXT = /\b(?:lentes?|slow|latence|latency|sql|postgres(?:ql)?|mariadb|mysql|plans? d execution|execution plans?)\b/u;
const AUTH_OBJECT = /\b(?:authentification|authentication|jetons? de session|session tokens?)\b/u;
const AUTH_CONTEXT = /\b(?:cote serveur|server side|middleware|api|backend|jwt|oauth|openid connect|session tokens?|jetons? de session)\b/u;
const API_CONSUMPTION_ACTION = /^(?:integrer|integrate)\b/u;
const API_SERVER_INTEGRATION = /\b(?:cote serveur|server side|backend|persistance|persistence|webhooks? entrants?|server to server)\b/u;
const INFRA_ONLY = /\b(?:ci cd|pipelines? de deploiement|serveurs? (?:linux|windows)|infrastructure(?:s)?|cluster(?:s)? kubernetes|helm|argo cd)\b/u;
const BACKEND_CLAUSE_EXCLUSIONS = /\b(?:equipes? api|api teams?|licences? api|uniquement (?:les )?tests? (?:playwright|d interface))\b/u;

function hasBackendDuty(clause: string): boolean {
  if (BACKEND_CLAUSE_EXCLUSIONS.test(clause)) return false;
  if (BACKEND_NOMINAL_DUTY.test(clause) && !INFRA_ONLY.test(clause)) return true;
  const action = BACKEND_ACTION.exec(clause);
  if (!action) return false;
  const object = clause.slice(action[0].length).trim();

  if (INFRA_ONLY.test(clause)) return false;
  if (API_OBJECT_AT_START.test(object)) {
    if (!API_CONSUMPTION_ACTION.test(action[0])) return true;
    return API_SERVER_INTEGRATION.test(clause);
  }
  if (SERVER_OBJECT.test(clause)) return true;
  return (
    (SERVICE_APPLICATION.test(clause) && APPLICATION_STACK.test(clause) && !CLIENT_APPLICATION.test(clause)) ||
    (BACKEND_QUERY_ACTION.test(action[0]) && QUERY_OBJECT.test(object) && QUERY_CONTEXT.test(object)) ||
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
  if (family === "backend") return positiveDutySpans(text).some(span => {
    const arms = span.split(SEPARATE_BACKEND_ACTION);
    if (arms.some(hasBackendDuty)) return true;
    // A follow-up persistence action can ground a partner integration, but
    // QA or consuming the API in a frontend does not show server ownership.
    const action = BACKEND_ACTION.exec(arms[0] ?? "");
    return !!action && API_CONSUMPTION_ACTION.test(action[0]) &&
      API_OBJECT_AT_START.test((arms[0] ?? "").slice(action[0].length).trim()) &&
      arms.slice(1).some(arm => API_SERVER_INTEGRATION.test(arm));
  });
  return positiveDutySpans(text).some(clause =>
    (family !== "product-design" && DATA_ACTION.test(clause) &&
      ([...clause.matchAll(DATA_OBJECT)].length > 0 ||
        (PIPELINE.test(clause) && PIPELINE_DATA_CONTEXT.test(clause) && !PIPELINE_SALES_CONTEXT.test(clause)))) ||
    (family !== "data-engineering" && DESIGN_ACTION.test(clause) &&
      ([...clause.matchAll(DESIGN_OBJECT)].length > 0 ||
        (GENERIC_DESIGN_OBJECT.test(clause) && DESIGN_DIGITAL_CONTEXT.test(clause) && !PHYSICAL_DESIGN_CONTEXT.test(clause))))
  );
}
