import { createHash } from "node:crypto";
import { applyIncrementalMatch } from "./incremental-match.js";

const known = { id: "one", conditionsVersion: "a".repeat(64) };
const updated = { id: "one", conditionsVersion: "b".repeat(64) };
const unknown = { id: "one" };
const distinct = { id: "two", conditionsVersion: known.conditionsVersion };
const revision = "c".repeat(64);
const request = {
  expectedRevision: revision,
  evaluatedOfferDigests: [createHash("sha256")
    .update(JSON.stringify([known.id, known.conditionsVersion])).digest("hex")],
};

it("excludes only the same public job id and conditions version and preserves input order", () => {
  expect(applyIncrementalMatch([distinct, known, unknown, updated], request, revision)).toEqual({
    jobs: [distinct, unknown, updated], mode: "new-only", skipped: 1,
  });
});

it("keeps all eligible jobs by default or if the expected ranking revision is stale", () => {
  const jobs = [distinct, known];
  expect(applyIncrementalMatch(jobs, undefined, revision)).toEqual({ jobs, mode: "full", skipped: 0 });
  expect(applyIncrementalMatch(jobs, request, undefined)).toEqual({ jobs, mode: "full", skipped: 0 });
  expect(applyIncrementalMatch(jobs, request, "d".repeat(64))).toEqual({ jobs, mode: "full", skipped: 0 });
});
