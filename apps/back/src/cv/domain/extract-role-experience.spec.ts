import { evaluateCvRoleExperience } from "./extract-role-experience.js";

describe("evidence-based role experience extraction", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  it("counts the direct apprenticeship and employment role for all documented months", () => {
    const text = [
      "## Expériences professionnelles",
      "### Développeuse backend — Alternance, janvier 2017 – décembre 2020",
      "### Ingénieure backend — CDI, janvier 2021 – décembre 2024",
    ].join("\r\n");
    expect(evaluateCvRoleExperience(text, "Backend Engineer", now).directMonths).toBe(96);
  });

  it("counts the same dated entries differently for the corrected role", () => {
    const text = [
      "## Expérience professionnelle",
      "### Ingénieur backend",
      "2024-01 – 2024-12",
      "### Data Engineer",
      "2016-01 – 2023-12",
    ].join("\n");
    expect(evaluateCvRoleExperience(text, "Backend Engineer", now)).toEqual({
      directMonths: 12, adjacentMonths: 96, hasPersonalProjectEvidence: false,
    });
    expect(evaluateCvRoleExperience(text, "Data Engineer", now)).toEqual({
      directMonths: 96, adjacentMonths: 12, hasPersonalProjectEvidence: false,
    });
  });

  it("does not promote a project date, explicit skill, or unscoped summary to professional time", () => {
    const text = [
      "Backend Engineer",
      "10 ans d’expérience, TypeScript.",
      "## Projets personnels",
      "Ingénieure backend — création 2010-01 – aujourd’hui",
      "## Compétences",
      "TypeScript et PostgreSQL",
    ].join("\n");
    expect(evaluateCvRoleExperience(text, "Backend Engineer", now)).toEqual({
      directMonths: null, adjacentMonths: null, hasPersonalProjectEvidence: true,
    });
  });

  it("does not use a generic developer CV headline or a technology keyword to infer direct backend time", () => {
    const text = "TypeScript développeuse – 8 ans d’expérience\n## Compétences\nNode.js, PostgreSQL, TypeScript.";
    expect(evaluateCvRoleExperience(text, "Backend Engineer", now).directMonths).toBe(null);
  });
});
