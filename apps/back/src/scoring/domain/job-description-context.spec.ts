import { buildJobDescriptionContext } from "./job-description-context.js";

describe("buildJobDescriptionContext", () => {
  it("preserves short descriptions verbatim", () => {
    const description = "Missions : concevoir des API.\r\nCertification X obligatoire.";
    expect(buildJobDescriptionContext(description)).toEqual({ text: description, omittedEssentialGroups: 0, knockoutExcerpts: ["Certification X obligatoire."], optionalExcerpts: [] });
  });

  it("keeps duties and late mandatory conditions in one budget, including CRLF alternatives", () => {
    const intro = "Présentation du groupe. ".repeat(110);
    const description = [intro, "Missions :", "- Développer une API 🚀.", "Profil recherché :",
      "- Certification X obligatoire pour le site A.",
      "  Ou certification Y à condition que l’équipe valide l’équivalence.",
      "  Sauf pour les missions temporaires à distance.",
    ].join("\r\n");
    const result = buildJobDescriptionContext(description);
    expect(result.text.length).toBeLessThanOrEqual(2_000);
    expect(result.text).toContain("Développer une API 🚀.");
    expect(result.text).toContain("Certification X obligatoire pour le site A.\nOu certification Y");
    expect(result.text).toContain("Sauf pour les missions temporaires");
    expect(result.omittedEssentialGroups).toBe(0);
  });

  it("does not turn a generic profile or an explicitly optional skill into a knockout", () => {
    const description = ["Profil recherché :", "Vue est un plus.", "Connaissance d’un ERP non obligatoire.",
      "Docker", "Exigences obligatoires :", "Certification X.",
    ].join("\n");
    const result = buildJobDescriptionContext(description, 45);
    expect(result.text).toContain("Certification X.");
    expect(result.text).not.toContain("Vue");
    expect(result.text).not.toContain("ERP");
    expect(result.omittedEssentialGroups).toBe(0);
  });

  it("keeps a mandatory requirement when the same sentence also says another skill is optional", () => {
    const intro = "Présentation du groupe. ".repeat(110);
    const description = intro + "\nCertification X obligatoire, Vue n’est pas obligatoire.";
    const result = buildJobDescriptionContext(description, 100);
    expect(result.text).toContain("Certification X obligatoire");
    expect(result.text).toContain("Vue n’est pas obligatoire");
  });

  it("reports an omitted mandatory group instead of truncating away its exception", () => {
    const description = ["Certification X obligatoire pour le site A.",
      "Sauf " + "condition particulière ".repeat(110), "Avantages : cabanon à vélos."].join("\n");
    const result = buildJobDescriptionContext(description);
    expect(result.text).not.toContain("Certification X obligatoire");
    expect(result.text).not.toContain("Sauf");
    expect(result.text.length).toBeLessThanOrEqual(2_000);
    expect(result.omittedEssentialGroups).toBe(1);
  });

  it("preserves an English mandatory qualification and its conditional alternative", () => {
    const description = ["About us: " + "Long company introduction ".repeat(100),
      "Must-haves: Commercial licence.",
      "Or equivalent certification provided the licence remains valid.",
      "Responsibilities: You will inspect municipal buildings.",
    ].join("\n");
    const result = buildJobDescriptionContext(description, 200);
    expect(result.text).toContain("Commercial licence.\nOr equivalent certification");
    expect(result.text).toContain("inspect municipal buildings");
    expect(result.text.length).toBeLessThanOrEqual(200);
  });
});
