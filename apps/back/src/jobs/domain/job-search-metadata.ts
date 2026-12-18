import type { RemotePolicy } from "./job.entity.js";

interface AnnualSalary {
  readonly salaryMin?: number;
  readonly salaryMax?: number;
}

export function annualSalary(label: string = ""): AnnualSalary {
  if (/(?:^|[^\p{L}\p{N}])(?:estimations?|estim[ée]e?s?|indicati(?:f|ve)s?|approximati(?:f|ve)s?)(?![\p{L}\p{N}])/iu.test(label.normalize("NFC"))) return {};
  const structured = /^(Annuel|Mensuel)\s+(?:de\s+)?(\d+(?:[.,]\d+)?)\s+Euros?(?:\s+à\s+(\d+(?:[.,]\d+)?)\s+Euros?)?(?:\s+sur\s+(\d+(?:[.,]\d+)?)\s+mois)?$/iu.exec(label.trim());
  if (structured) {
    const [, unit = "", min = "", max = min, months = "12"] = structured;
    const factor = unit.toLowerCase() === "mensuel" ? Number(months.replace(",", ".")) : 1;
    const salaryMin = Math.round(Number(min.replace(",", ".")) * factor);
    const salaryMax = Math.round(Number(max.replace(",", ".")) * factor);
    return salaryMin > 0 && salaryMin <= salaryMax && salaryMax <= 999_999_999
      ? { salaryMin, salaryMax }
      : {};
  }
  const explicit = /^(\d+(?:[ \u00a0\u202f]\d{3})*)\s*(?:(?:€|euros?)?\s*(?:à|[-–—])\s*(\d+(?:[ \u00a0\u202f]\d{3})*))?\s*(?:€|euros?)\s+fixes?\s+par an\b/iu.exec(label.trim());
  const salaryMin = Number(explicit?.[1]?.replace(/\s/g, ""));
  const salaryMax = explicit?.[2] ? Number(explicit[2].replace(/\s/g, "")) : salaryMin;
  return salaryMin > 0 && salaryMin <= salaryMax && salaryMax <= 999_999_999
    ? { salaryMin, salaryMax }
    : {};
}

export function workMode(description: string): RemotePolicy {
  const onsite = /\b(?:100\s*%\s+sur site|(?:poste|travail) (?:exclusivement )?sur site|(?:sans|pas de|aucun) télétravail)\b/iu;
  const hybrid = /\b(?:mode hybride|travail hybride|télétravail partiel|[1-4]\s+jours? de télétravail par semaine)\b/iu;
  const full = /(?:\btélétravail intégral\b|\b100\s*%\s+(?:en\s+)?(?:télétravail|remote)\b)/iu;
  const excluded = /\b(?:ni|sans|pas de|aucun)\s+télétravail intégral\b|\btélétravail intégral\s+(?:impossible|exclu|non autorisé)(?![\p{L}\p{N}])/iu;
  if (onsite.test(description)) return "OnSite";
  if (hybrid.test(description)) return "Hybrid";
  if (full.test(description) && !excluded.test(description)) return "Full";
  return "Unknown";
}
