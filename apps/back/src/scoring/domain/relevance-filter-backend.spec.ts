import type { CvContext } from "@cv/domain/cv-context.entity.js";
import type { Job } from "@jobs/domain/job.entity.js";
import { StubEmbeddingProviderAdapter } from "../infrastructure/adapters/output/embedding/stub-embedding-provider.adapter.js";
import { computeRelevanceScore } from "./relevance-filter.js";

const embed = new StubEmbeddingProviderAdapter();

function cv(targetRole: string, techStack: readonly string[] = []): CvContext {
  return { targetRole, techStack, seniority: null, location: null, excludedKeywords: [], contractTypes: [], salaryFloor: null };
}

function job(title: string, description: string): Job {
  return {
    id: "synthetic", title, description, company: "Employeur fictif",
    location: "France", contractType: "CDI", remotePolicy: "Hybrid", url: "https://example.invalid/job",
    source: "fixture", sourceJobId: null, dedupKey: "synthetic",
    fetchedAt: new Date("2026-12-18T12:00:00Z"),
  };
}

async function score(target: string, title: string, description: string, technologies: readonly string[] = []) {
  return computeRelevanceScore(cv(target, technologies), job(title, description), embed, 0.25);
}

describe("backend role from positive application duties", () => {
  it.each([
    ["Développeuse back-end", "Maintenance services", "Fiabiliser des services Fastify et diagnostiquer les erreurs applicatives."],
    ["Backend Engineer", "Qualité des commandes", "Écrire les tests de contrat de l’API REST et corriger les routes qui échouent."],
    ["Backend Engineer", "Fonctions de facturation", "Mettre en œuvre les endpoints de facturation et mesurer la latence."],
    ["Backend Engineer", "Disponibilité SaaS", "Diagnostiquer les requêtes PostgreSQL lentes d’une application Django."],
    ["Backend Engineer", "Identité clients", "Implémenter des jetons de session et l’authentification côté serveur."],
    ["Backend Engineer", "Intégrations partenaires", "Intégrer des API SOAP partenaires et gérer les erreurs côté serveur."],
  ])("admits a positive duty for %s / %s", async (target, title, description) => {
    expect(await score(target, title, description)).toBeGreaterThan(0);
  });

  it.each([
    ["Backend Engineer", "Écrire uniquement les tests Playwright d’interface et rapporter les bugs à l’équipe API."],
    ["Backend Engineer", "Écrire les tests de contrat de l’API REST ; rôle exclusivement QA."],
    ["Backend Engineer", "Maintenir les serveurs et construire les pipelines CI/CD pour les applications TypeScript."],
    ["Backend Engineer", "Intégrer les nouveaux collaborateurs dans notre organisation et maintenir les liens avec les équipes API."],
    ["Backend Engineer", "Maintain CI/CD pipelines for the API, without writing any application code."],
    ["Backend Engineer", "Gérer les licences API SaaS et l’authentification des comptes via un portail administratif."],
    ["Backend Engineer", "Maintenir le portail sans développer d’API ni corriger les endpoints de facturation."],
    ["Développeur backend mobile", "Missions uniquement iOS Swift natif ; aucune API serveur à concevoir ni à maintenir."],
  ])("rejects superficial or negated backend evidence in %s", async (title, description) => {
    expect(await score("Backend Engineer", title, description, ["TypeScript", "Playwright"])).toBe(0);
  });

  it("preserves the stronger backend signal for an offer with occasional data duties", async () => {
    const title = "Backend Engineer";
    const text = "Missions : Développer des API en TypeScript. Maintenir les services backend et PostgreSQL. Piloter ponctuellement un export data.";
    expect(await score("Backend Engineer", title, text, ["TypeScript", "PostgreSQL"])).toBe(6);
    expect(await score("Data Engineer", title, text, ["TypeScript", "PostgreSQL"])).toBe(4);
  });
});
