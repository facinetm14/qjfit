import { explicitJobMinimumExperienceMonths } from "./job-minimum-experience.js";

describe("explicit experience minimum", () => {
  it.each([
    ["Requis : au moins 2 ans d’expérience.", 24],
    ["At least 18 months of experience maintaining APIs.", 18],
    ["2 ans d'expérience minimum.", 24],
    ["2 ans minimum d’expérience.", 24],
    ["5+ years of experience.", 60],
  ])("returns an explicit minimum in months for %s", (text, months) => {
    expect(explicitJobMinimumExperienceMonths(text)).toBe(months);
  });

  it.each([
    "Ingénieur senior. Aucune durée indiquée.",
    "Expérience 4 (code partenaire).",
    "Au moins 2 ans d’expérience ou diplôme équivalent.",
    "Au moins 2 ans d’expérience.\nOu un diplôme équivalent.",
    "Au moins 2 ans d’expérience. Minimum of 3 years of experience.",
    "Société fondée il y a 12 ans.",
  ])("does not infer an unsupported minimum for %s", text => {
    expect(explicitJobMinimumExperienceMonths(text)).toBe(null);
  });
});
