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

describe("mission-based data engineering and product design relevance", () => {
  it.each([
    ["Data Engineer", "Plateforme de données retail",
      "Construire des pipelines Python/Airflow et des modèles SQL dbt dans BigQuery ; traiter les incidents de qualité."],
    ["Ingénieure des données", "Entrepôt analytique",
      "Orchestrer les pipelines de collecte et maintenir des tables partitionnées."],
    ["Product Designer", "Parcours SaaS accessible",
      "Conduire la recherche utilisateur, prototyper dans Figma et vérifier les parcours avec des tests et critères WCAG."],
    ["Designer produit", "Amélioration des formulaires",
      "Mener des tests d’utilisabilité puis cartographier les besoins des utilisateurs."],
  ])("retains explicit missions for %s without requiring its title/stack verbatim", async (target, title, description) => {
    expect(await score(target, title, description)).toBeGreaterThan(0);
  });

  it.each([
    ["Data Engineer", "Data Engineer paie",
      "Gérer les bulletins dans un outil existant ; Python et SQL sont cités dans le contexte, non utilisés dans la mission."],
    ["Ingénieur de données", "Ingénieur de données administratif",
      "Maintenir les fiches de paie sans construire de pipelines ni d’entrepôt de données."],
    ["Product Designer", "Product Designer production",
      "Concevoir exclusivement des vidéos publicitaires ; Figma sert uniquement à lire le brief."],
    ["Designer produit", "Designer produit commercial",
      "Piloter des ventes en boutique ; le design system décrit la marque mais ne fait pas partie du poste."],
    ["Data Engineer", "Responsable commercial",
      "Construire des pipelines de prospection commerciale dans notre CRM."],
    ["Data Engineer", "Data Engineer paie",
      "Maintenir le logiciel de paie sans écrire d’ETL ni construire de pipelines ou d’entrepôts de données."],
    ["Product Designer", "Ingénieur mécanique",
      "Concevoir des prototypes de pièces mécaniques sur imprimante 3D."],
    ["Data Engineer", "Ingénieur commercial",
      "Construire des pipelines de prospection commerciale en Python pour le CRM."],
    ["Data Engineer", "DevOps Engineer",
      "Construire des pipelines CI/CD pour les applications Python."],
    ["Product Designer", "Technicien bureau d’études",
      "Concevoir des prototypes de pièces mécaniques avec une application de CAO."],
    ["Product Designer", "Concepteur protection industrielle",
      "Concevoir des écrans de protection pour machines-outils."],
    ["Product Designer", "Designer d’emballage",
      "Concevoir des maquettes d’emballage pour la mise en rayon."],
  ])("rejects superficial titles and tool mentions for %s", async (target, title, description) => {
    expect(await score(target, title, description, ["Python", "Figma"])).toBe(0);
  });

  it("preserves the existing backend signal and the weaker adjacent data signal", async () => {
    const title = "Backend Engineer";
    const text = "Missions : Développer des API en TypeScript. Maintenir les services backend et PostgreSQL. Piloter ponctuellement un export data.";
    const backend = await score("Backend Engineer", title, text, ["TypeScript", "PostgreSQL"]);
    const data = await score("Data Engineer", title, text, ["TypeScript", "PostgreSQL"]);
    expect(backend).toBe(6);
    expect(data).toBe(4);
  });
});
