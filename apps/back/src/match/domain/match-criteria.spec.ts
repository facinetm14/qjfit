import type { Job } from "@jobs/domain/job.entity.js";
import { matchesSearchCriteria, parseSearchCriteria } from "./match-criteria.js";

const now = new Date("2026-11-28T12:00:00Z");
const offer: Pick<Job, "publishedAt" | "remotePolicy" | "salaryMax" | "contractType" | "description"> = {
  publishedAt: new Date("2026-11-26T12:00:00Z"),
  remotePolicy: "Full",
  salaryMax: 45000,
  contractType: "CDI",
  description: "Télétravail intégral depuis toute la France.",
};

it("applies independent optional filters to source publication, confirmed work mode and fixed salary", () => {
  const criteria = parseSearchCriteria({
    publishedWithinHours: "48",
    remotePolicy: "Full",
    minimumSalary: "45000",
    targetRole: " Backend ",
  });
  expect(criteria.targetRole).toBe("Backend");
  expect(matchesSearchCriteria(offer, criteria, now)).toBe(true);
  expect(matchesSearchCriteria({ ...offer, publishedAt: null }, criteria, now)).toBe(false);
  expect(matchesSearchCriteria({ ...offer, remotePolicy: "Unknown" }, criteria, now)).toBe(false);
  expect(matchesSearchCriteria({ ...offer, salaryMax: 44999 }, criteria, now)).toBe(false);
  expect(matchesSearchCriteria({ ...offer, contractType: "Freelance" }, criteria, now)).toBe(false);
  expect(matchesSearchCriteria({ remotePolicy: "Unknown", contractType: "Other", description: "" }, {}, now)).toBe(true);
});

it.each([{ publishedWithinHours: "96" }, { minimumSalary: "-1" }, { minimumSalary: "" }, { remotePolicy: "Maybe" }])(
  "rejects invalid submitted criteria %p", (body) => {
    expect(() => parseSearchCriteria(body)).toThrow();
  },
);

it.each([
  ["Télétravail intégral depuis toute la France.", "Lyon", true],
  ["Télétravail intégral réservé aux résidents de Bretagne.", "Lyon", false],
  ["Télétravail intégral réservé aux résidents de Bretagne.", "Rennes", true],
  ["Télétravail intégral (hors Bretagne).", "Rennes", false],
  ["Télétravail intégral (hors Bretagne).", "Lyon", true],
  ["Télétravail intégral. Résidence obligatoire en Île-de-France.", "Paris", true],
  ["Télétravail intégral. Résidence obligatoire en Île-de-France.", "Lyon", false],
  ["Télétravail intégral réservé aux résidents de Bretagne ou de Normandie.", "Lyon", true],
  ["Télétravail intégral réservé aux résidents de Bretagne.", null, true],
  ["Télétravail intégral. Notre équipe se situe en Bretagne.", "Lyon", true],
  ["Télétravail intégral réservé aux résidents de Nantes.", "Lyon", false],
  ["Télétravail intégral réservé aux résidents de Nantes.", "Nantes", true],
] as const)("checks only explicit and resolvable residence policy %s for %s", (description, location, expected) => {
  expect(matchesSearchCriteria({ ...offer, description }, { remotePolicy: "Full" }, now, location)).toBe(expected);
  expect(matchesSearchCriteria({ ...offer, description }, {}, now, location)).toBe(true);
});
