import { buildJobDescriptionContext } from "../../domain/job-description-context.js";
import { applyQualificationScoring } from "./apply-qualification-scoring.js";

const mandatory = "Certification C1 obligatoire pour le site principal.";
const alternative = "Ou équivalence reconnue si le client l’accepte.";
const optional = "Terraform est un plus.";
const context = buildJobDescriptionContext(
  "Présentation entreprise. ".repeat(120) + "\nExigences :\n" + mandatory + "\n" + alternative + "\nAtouts :\n" + optional,
);
const cvMarkdown = "Maintenance de l’infrastructure avec Terraform.";
const common = {
  cvMarkdown,
  context,
  score: 74,
  missingSkills: ["Terraform", "Certification C1"],
};
const candidate = {
  qualification: "Certification C1",
  jobExcerpt: mandatory + "\n" + alternative,
};
const bonus = {
  optionalQualifications: [{ qualification: "Terraform", jobExcerpt: optional }],
  verifiedSkills: [{ skill: "Terraform", level: "Mise en pratique", excerpt: cvMarkdown }],
};

describe("qualification scoring", () => {
  it("adds a documented optional bonus first, then caps a preserved knockout at 74", () => {
    expect(applyQualificationScoring({ ...common, ...bonus }).score).toBe(75);
    expect(applyQualificationScoring({ ...common, ...bonus, knockoutGaps: [candidate] })).toEqual({
      score: 74,
      missingSkills: ["Exigence éliminatoire non confirmée : Certification C1."],
    });
  });
  it("does not suppress the offer or invent a knockout from an incomplete or fabricated citation", () => {
    const result = applyQualificationScoring({
      ...common,
      score: 90,
      knockoutGaps: [
        { ...candidate, jobExcerpt: mandatory },
        { ...candidate, jobExcerpt: "Cette certification est indispensable." },
        { qualification: "Terraform", jobExcerpt: optional },
      ],
    });
    expect(result).toEqual({ score: 90, missingSkills: ["Certification C1"] });
  });
  it("does not cap an explicitly documented qualification the provider omitted", () => {
    const result = applyQualificationScoring({
      ...common, score: 90,
      cvMarkdown: "Certification C1 obtenue en 2025.",
      knockoutGaps: [candidate],
    });
    expect(result.score).toBe(90);
  });
  it("does not add or subtract optional points without verified CV evidence", () => {
    const result = applyQualificationScoring({
      ...common, cvMarkdown: "Exploitation d’une API.", score: 62,
      optionalQualifications: bonus.optionalQualifications, missingSkills: ["Terraform"],
    });
    expect(result).toEqual({ score: 62, missingSkills: [] });
  });
});
