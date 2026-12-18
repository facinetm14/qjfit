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
    ["Backend Engineer", "Qualité des commandes", "Écrire les tests de contrat de l’API REST et corriger les routes HTTP qui échouent."],
    ["Backend Engineer", "Fonctions de facturation", "Mettre en œuvre les endpoints de facturation et mesurer la latence."],
    ["Backend Engineer", "Disponibilité SaaS", "Diagnostiquer les requêtes PostgreSQL lentes d’une application Django."],
    ["Backend Engineer", "Mission mixte", "Développer une API REST et maintenir les pipelines CI/CD."],
    ["Backend Engineer", "Ingénierie produit", "Vous ne ferez pas uniquement du QA. Fiabiliser les services backend et développer des API REST."],
    ["Backend Engineer", "Backend Engineer", "Missions : Vous développerez des API REST en Node.js et TypeScript."],
    ["Backend Engineer", "Développement produit", "Vous développez des API REST fournisseurs et vous maintiendrez les endpoints HTTP."],
    ["Backend Engineer", "Backend Engineer", "Vous maintiendrez des services backend Rust."],
    ["Backend Engineer", "Backend Engineer", "Python requis."],
    ["Backend Engineer", "Backend Engineer", "Deux ans d’expérience minimum."],
    ["Backend Engineer", "Backend Engineer", "Vos principales missions :\n- Migration des API internes"],
    ["Backend Engineer", "Architecture côté serveur", "Maintenance des API internes et optimisation des délais de réponse."],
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
    ["Backend Engineer", "Intégrer les nouveaux collaborateurs à l’équipe en charge de l’API REST."],
    ["Backend Engineer", "Construire des tableaux de bord pour analyser les requêtes SQL des analystes."],
    ["Backend Engineer", "Écrire les tests de contrat pour l’API REST. Le poste est 100 % QA."],
    ["Backend Engineer", "Maintain client applications and write PostgreSQL reports for the finance team."],
    ["QA Automation Engineer", "Écrire des tests de contrat de l’API REST et exécuter des campagnes de non-régression."],
    ["Frontend Engineer", "Intégrer les API REST dans une application React et corriger les composants d’interface."],
    ["Ingénieur DevOps", "Maintenir les services applicatifs via Helm et Argo CD, et superviser leurs déploiements."],
    ["Product Designer", "Python requis."],
    ["Backend Engineer télévente", "Python requis."],
    ["Backend Engineer", "Missions : Gérer les réservations. Profil recherché : Python requis."],
    ["Backend Engineer", "Missions : Surveiller les tournées d’entrepôt. Profil recherché : Deux ans d’expérience minimum."],
    ["Backend Engineer", "Contacter les prospects par téléphone et prendre leurs commandes. Python requis."],
    ["Backend Engineer", "Python requis. Contacter les prospects par téléphone et prendre leurs commandes."],
    ["Backend Engineer", "Créer des écrans React pour le portail métier. Profil recherché : Python requis."],
    ["Backend Engineer", "Profil recherché : Python requis. Effectuer des campagnes de QA manuelle."],
    ["Backend Engineer", "Contacter les prospects par téléphone, Python requis."],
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
