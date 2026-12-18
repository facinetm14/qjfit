import { FRENCH_CITY_REGIONS, FRENCH_REGIONS } from "@shared/domain/french-region.js";

type Place = { readonly kind: "city" | "region"; readonly name: string; readonly region: string };

function words(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\p{Pd}'’]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const places = new Map<string, Place>([
  ...FRENCH_REGIONS.map((region): [string, Place] => {
    const name = words(region);
    return [name, { kind: "region", name, region: name }];
  }),
  ...Object.entries(FRENCH_CITY_REGIONS).map(([city, region]): [string, Place] => {
    const name = words(city);
    return [name, { kind: "city", name, region: words(region) }];
  }),
]);

const remote = /^\s*(?:teletravail integral|100\s*%\s*(?:en\s+)?(?:teletravail|remote))(?:\s*[:(]\s*|\s+)/u;
const restrictedResidence = /^(?:(?:reserve|limite) (?:aux (?:candidats |personnes )?residents?|aux candidats residant|aux personnes residant|a des residents?)|residence (?:requise|obligatoire)|uniquement)(?: d | de | du | en | dans | a | au )(.+)$/u;
const excludedTerritory = /^(?:hors|sauf|a l exception d|a l exception de) (.+)$/u;
const article = /^(?:la region |la |le |l )/u;

// Deliberately recognize a single named French place and explicit clauses,
// not arbitrary place names in offer prose. Non-matching or multiple scopes
// (including unions and conditional policies) are not grounds for exclusion.
export function permitsRemoteTerritory(description: string, visitorLocation: string | null): boolean {
  const visitor = visitorLocation ? places.get(words(visitorLocation)) : undefined;
  if (!visitor) return true;

  const rules = [];
  for (const rawClause of description.split(/[.!?;\n]/u)) {
    const clause = words(rawClause).replace(/\)\s*$/u, "").trim();
    const prefix = remote.exec(clause);
    const policy = prefix ? clause.slice(prefix[0].length) : clause;
    const required = (prefix || policy.startsWith("residence ")) && restrictedResidence.exec(policy);
    const excluded = prefix && excludedTerritory.exec(policy);
    const value = required ? required[1] : excluded ? excluded[1] : undefined;
    if (required || excluded) rules.push({ territory: value ? places.get(value.replace(article, "")) : undefined, excluded: Boolean(excluded) });
  }
  if (rules.length !== 1) return true;
  const [rule] = rules;
  const target = rule?.territory;
  if (!rule || !target) return true;

  if (target.kind === "region") {
    return rule.excluded ? visitor.region !== target.region : visitor.region === target.region;
  }
  if (visitor.kind === "region" && visitor.region === target.region) return true;
  const sameCity = visitor.kind === "city" && visitor.name === target.name;
  return rule.excluded ? !sameCity : sameCity;
}
