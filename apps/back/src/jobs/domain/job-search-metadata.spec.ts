import { annualSalary, workMode } from "./job-search-metadata.js";

it("normalizes explicit annual and monthly fixed pay without including bonuses or daily rates", () => {
  expect(annualSalary("Annuel de 40000.0 Euros à 47000.0 Euros sur 12.0 mois")).toEqual({ salaryMin: 40000, salaryMax: 47000 });
  expect(annualSalary("Mensuel de 3500 Euros sur 13 mois")).toEqual({ salaryMin: 45500, salaryMax: 45500 });
  expect(annualSalary("42 000 € fixes par an + 8 000 € de prime")).toEqual({ salaryMin: 42000, salaryMax: 42000 });
  expect(annualSalary("Estimation annuelle de 48000 euros")).toEqual({});
  expect(annualSalary("500 euros par jour")).toEqual({});
});

it("retains the complete fixed annual salary range and ignores postfixed estimates", () => {
  expect(annualSalary("40 000–47 000 € fixes par an")).toEqual({ salaryMin: 40000, salaryMax: 47000 });
  expect(annualSalary("40 000 € à 47 000 € fixes par an")).toEqual({ salaryMin: 40000, salaryMax: 47000 });
  for (const label of [
    "45 000 € fixes par an (estimation)",
    "45 000 € fixes par an (estimé)",
    "45 000 € fixes par an (indicatif)",
    "500–700 € / jour",
    "Forfait de 2 000 €",
    "Salaire selon profil",
  ]) {
    expect(annualSalary(label)).toEqual({});
  }
});

it("requires explicit evidence for a work mode", () => {
  expect(workMode("Télétravail possible")).toBe("Unknown");
  expect(workMode("Télétravail intégral depuis toute la France")).toBe("Full");
  expect(workMode("Télétravail intégral impossible. Poste 100 % sur site")).toBe("OnSite");
  expect(workMode("Mode hybride")).toBe("Hybrid");
});
