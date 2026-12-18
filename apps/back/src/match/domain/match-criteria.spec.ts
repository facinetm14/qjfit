import type { Job } from "@jobs/domain/job.entity.js";
import { matchesSearchCriteria, parseSearchCriteria } from "./match-criteria.js";

const now = new Date("2026-11-28T12:00:00Z");
const offer: Pick<Job, "publishedAt" | "remotePolicy" | "salaryMax" | "contractType"> = {
  publishedAt: new Date("2026-11-26T12:00:00Z"),
  remotePolicy: "Full",
  salaryMax: 45000,
  contractType: "CDI",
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
  expect(matchesSearchCriteria({ remotePolicy: "Unknown", contractType: "Other" }, {}, now)).toBe(true);
});

it.each([{ publishedWithinHours: "96" }, { minimumSalary: "-1" }, { minimumSalary: "" }, { remotePolicy: "Maybe" }])(
  "rejects invalid submitted criteria %p", (body) => {
    expect(() => parseSearchCriteria(body)).toThrow();
  },
);
