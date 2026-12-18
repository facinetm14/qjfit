import { documentedRoleExperience, type CvExperienceEvidence } from "@cv/domain/documented-role-experience.js";
import { assessExperience, OFFER_LEVEL_UNSPECIFIED } from "./assess-role-experience.js";

function entry(kind: CvExperienceEvidence["kind"], relation: CvExperienceEvidence["relation"], role: string, period: string): CvExperienceEvidence {
  return { kind, relation, entryQuote: role + " — " + period, roleQuote: role, periodQuote: period };
}

describe("documented role experience", () => {
  it("counts the full documented apprenticeship and does not penalize exceeding a minimum", () => {
    const evidence = [
      entry("apprenticeship", "direct", "Développement API", "janvier 2017 – décembre 2020"),
      entry("employment", "direct", "Ingénierie API", "2021-01 – 2024-12"),
    ];
    const experience = documentedRoleExperience(evidence.map(e => e.entryQuote).join("\n"), evidence, "2026-12");
    expect(experience.directMonths).toBe(96);
    expect(assessExperience(experience, 24, 84, 0)).toEqual({
      requirementFit: "meets-minimum", adjacentBonus: 0, scoreBeforeRequirementCap: 84,
    });
  });
  it("keeps eight adjacent years out of the one direct year but caps the bonus at three", () => {
    const evidence = [
      entry("employment", "direct", "Backend", "1 an"),
      entry("employment", "adjacent", "QA technique", "8 ans"),
    ];
    const experience = documentedRoleExperience(evidence.map(e => e.entryQuote).join("\n"), evidence, "2026-12");
    expect(experience).toEqual({ directMonths: 12, adjacentMonths: 96, hasPersonalProjectEvidence: false });
    expect(assessExperience(experience, 24, 80, 20)).toEqual({
      requirementFit: "below-minimum", adjacentBonus: 3, scoreBeforeRequirementCap: 83,
    });
  });
  it("recognizes project achievements without turning publication date into professional seniority", () => {
    const evidence = [entry("personal-project", "direct", "Conception d’une API associative", "2016-01 — présent")];
    const experience = documentedRoleExperience(evidence[0]!.entryQuote, evidence, "2026-12");
    expect(experience).toEqual({ directMonths: null, adjacentMonths: null, hasPersonalProjectEvidence: true });
    expect(assessExperience(experience, 24, 68, 3).requirementFit).toBe("cv-experience-unconfirmed");
    expect(assessExperience(experience, null, 68, 3).requirementFit).toBe("offer-level-unspecified");
    expect(OFFER_LEVEL_UNSPECIFIED).toBe("niveau d’expérience non précisé");
  });
  it("does not add overlapping roles or undated durations twice", () => {
    const evidence = [
      entry("employment", "direct", "API", "2024-01 – 2024-12"),
      entry("apprenticeship", "direct", "Backend SaaS", "07/2024 – 12/2025"),
      entry("employment", "direct", "Ingestion", "18 mois"),
    ];
    const experience = documentedRoleExperience(evidence.map(e => e.entryQuote).join("\n"), evidence, "2026-12");
    expect(experience.directMonths).toBe(24);
  });
  it("requires the actual final CV text and explicit months instead of inferring dates from vague years", () => {
    const coarse = entry("employment", "direct", "Ingénieur logiciel senior", "2019 – 2026");
    const unsupported = entry("employment", "direct", "Backend", "8 ans");
    const hidden = { ...unsupported, entryQuote: unsupported.roleQuote };
    const experience = documentedRoleExperience(coarse.entryQuote + "\nBackend", [coarse, unsupported, hidden], "2026-12");
    expect(experience.directMonths).toBe(null);
  });
  it("does not credit future or incomplete calendar months", () => {
    const active = entry("apprenticeship", "direct", "Backend", "September 2025 – present");
    const future = entry("employment", "direct", "API", "2027-01 – 2027-04");
    const experience = documentedRoleExperience([active.entryQuote, future.entryQuote].join("\n"), [active, future], "2026-12");
    expect(experience.directMonths).toBe(15);
  });
});
