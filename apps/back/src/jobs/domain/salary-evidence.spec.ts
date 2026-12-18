import { jobConditionsVersion, selectSalaryEvidence, type SalaryEvidence } from "./salary-evidence.js";

const noEvidence: SalaryEvidence = { origin: "unknown", sourceKey: null, label: null, min: null, max: null };
const employer: SalaryEvidence = {
  origin: "employer", sourceKey: "employer-123", label: "42 000–49 000 € fixes", min: 42000, max: 49000,
};
const platform: SalaryEvidence = {
  origin: "platform", sourceKey: "platform-123", label: "48 000–61 000 € fixes", min: 48000, max: 61000,
};

it("always selects the employer's fixed range over the platform range", () => {
  expect([platform, employer].reduce(selectSalaryEvidence, noEvidence)).toEqual(employer);
  expect([employer, platform].reduce(selectSalaryEvidence, noEvidence)).toEqual(employer);
});

it("does not interpret absence as a withdrawal or an estimate or invalid range as fixed pay", () => {
  const omitted = { ...employer, label: null, min: null, max: null };
  expect(selectSalaryEvidence(employer, omitted)).toEqual(employer);
  expect(selectSalaryEvidence(employer, { ...platform, label: "Estimation", min: null, max: null })).toEqual(employer);
  expect(selectSalaryEvidence(noEvidence, { ...platform, label: "Invalid range", min: 48000, max: 42000 }))
    .toMatchObject({ min: null, max: null });
});

it("keeps a publisher's explicit negotiable salary distinct from a missing observation", () => {
  const negotiable = { ...employer, label: "Salaire négociable", min: null, max: null };
  expect(selectSalaryEvidence(employer, negotiable)).toEqual(negotiable);
  expect([negotiable, platform].reduce(selectSalaryEvidence, noEvidence)).toEqual(negotiable);
  expect([platform, negotiable].reduce(selectSalaryEvidence, noEvidence)).toEqual(negotiable);
});

it("has a deterministic tie-breaker across equally ranked publishers and permits a refresh by the same one", () => {
  const otherPlatform = { ...platform, sourceKey: "another-platform-123", min: 47000 };
  expect(selectSalaryEvidence(platform, otherPlatform)).toEqual(otherPlatform);
  expect(selectSalaryEvidence(otherPlatform, platform)).toEqual(otherPlatform);
  expect(selectSalaryEvidence(platform, { ...platform, max: 60000 })).toMatchObject({ max: 60000 });
});

it("fingerprints fixed conditions only, including a change to the effective range", () => {
  const job = { contractType: "CDI", remotePolicy: "Hybrid", salaryMin: employer.min, salaryMax: employer.max };
  const wordingOnly = { ...job, salaryLabel: "Même fourchette, différente rédaction" };
  expect(jobConditionsVersion(wordingOnly)).toEqual(jobConditionsVersion(job));
  expect(jobConditionsVersion({ ...job, salaryMax: 50000 })).not.toEqual(jobConditionsVersion(job));
  expect(jobConditionsVersion({ ...job, remotePolicy: "Full" })).not.toEqual(jobConditionsVersion(job));
  expect(jobConditionsVersion({ ...job, contractType: "CDD" })).not.toEqual(jobConditionsVersion(job));
  expect(jobConditionsVersion({ ...job, salaryMin: null, salaryMax: null }))
    .toEqual(jobConditionsVersion({ contractType: "CDI", remotePolicy: "Hybrid" }));
});
