import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assessHumanReview, sha256 } from "./release-gate.mjs";

const rawCorpus = readFileSync(new URL("./corpus.v1.json", import.meta.url), "utf8");
const corpus = JSON.parse(rawCorpus);

// These invented records exercise the gate, not ranking quality. Never export
// these as live evidence or use them to simulate an approved benchmark run.
function envelope() {
  const approval = {
    corpusSha256: sha256(rawCorpus),
    approvedBy: "Test-only reviewer",
    approvedAt: "2026-12-18T12:00:00Z",
    anchors: corpus.cvs.filter(cv => cv.id !== "cv-dev-nom-b")
      .map(cv => ({ cvId: cv.id, offerId: cv.expectedTopFive })),
  };
  const capture = {
    mode: "live-capture", model: "test-model", provider: "test-provider",
    sourceCommit: "a".repeat(40),
    corpusSha256: sha256(rawCorpus),
    anchorApprovalSha256: sha256(JSON.stringify(approval)),
    runSettings: corpus.runSettings, referenceTime: corpus.referenceTime,
    generationSettings: { fingerprint: "test-settings" },
    startedAt: "2026-12-18T12:10:00Z", finishedAt: "2026-12-18T12:20:00Z",
    cases: corpus.cvs.map(cv => {
      const offers = corpus.offers.filter(o => o.family === cv.family && o.id !== cv.expectedTopFive);
      return {
        cvId: cv.id,
        finalCvSha256: sha256(cv.markdown),
        filters: corpus.runSettings.filters,
        collected: corpus.offers.length,
        ranking: [cv.expectedTopFive, ...offers.slice(0, 9).map(offer => offer.id)]
          .map(offerId => ({ offerId, score: 80, skillEvidence: [] })),
      };
    }),
  };
  return { approval, capture };
}
function human(capture) {
  return {
    reviewedAt: "2026-12-18T13:00:00Z", reviewedBy: "Test reviewer",
    captureSha256: sha256(JSON.stringify(capture)),
    pairs: capture.cases.flatMap(row => row.ranking.filter(job => job.score >= 75).map(job => ({
      cvId: row.cvId, offerId: job.offerId, offTopic: false,
      allDisplayedQualificationsReviewed: true,
      qualifications: [],
    }))),
  };
}
function assess(approval, capture, review = human(capture)) {
  return assessHumanReview(rawCorpus, JSON.stringify(approval), JSON.stringify(capture), JSON.stringify(review));
}

test("checks at least 30 canonical pairs and never counts the name variant in coverage", () => {
  const { approval, capture } = envelope();
  let result = assess(approval, capture);
  assert.equal(result.pass, true);
  assert.equal(result.metrics.canonicalPairs, 30);
  assert.equal(result.metrics.reviewedNameVariantPairs, 10);
  assert.deepEqual(result.metrics.byFamily,{dev:10,data:10,design:10});
  const data = capture.cases.find(row => row.cvId === "cv-data");
  data.ranking.at(-1).score = 74;
  result = assess(approval, capture);
  assert.equal(result.pass, false);
  assert.match(result.failures.join(" "),/Fewer than 30.*data: fewer than 10/u);
});

test("strictly rejects 3 off-topic out of 30 even when the name control adds 10 more reviewed rows", () => {
  const { approval, capture } = envelope();
  const review = human(capture);
  for (const pair of review.pairs.slice(0, 3)) {
    pair.offTopic = true;
    pair.offTopicReason = "Synthetic gate failure";
  }
  assert.equal(assess(approval, capture, review).pass, false);
  review.pairs[2].offTopic = false;
  assert.equal(assess(approval, capture, review).pass, true);
});

test("checks both name variants' top 5 and freezes settings and name-control CV", () => {
  const { approval, capture } = envelope();
  const v = capture.cases.find(row => row.cvId === "cv-dev-nom-b");
  v.ranking.push(v.ranking.shift());
  const result = assess(approval, capture);
  assert.equal(result.pass, false);
  assert.match(result.failures.join(" "),/cv-dev-nom-b.*top 5/u);
  v.filters = { ...v.filters, workMode: "remote" };
  assert.throws(() => assess(approval, capture), /changed the search filters/u);
  v.filters = capture.runSettings.filters;
  v.finalCvSha256 = sha256("changed role");
  assert.throws(() => assess(approval, capture), /Final CV does not match/u);
});

test("requires every human-checked qualification to match displayed evidence and exact final CV text", () => {
  const { approval, capture } = envelope();
  const first = capture.cases[0].ranking[0];
  const exact = { skill: "Fastify", excerpt: "J’ai développé une API de réservation en TypeScript avec Fastify." };
  first.skillEvidence = [exact];
  const review = human(capture);
  assert.equal(assess(approval, capture, review).pass, false);
  review.pairs[0].qualifications = [{ ...exact, levelSupported: true }];
  assert.equal(assess(approval, capture, review).pass, true);
  review.pairs[0].qualifications[0].levelSupported = false;
  assert.match(assess(approval, capture, review).failures.join(" "), /not supported/u);

  const fake = { skill: "Fastify", excerpt: "This phrase is not in the final CV." };
  first.skillEvidence = [fake];
  const next = human(capture);
  next.pairs[0].qualifications = [{ ...fake, levelSupported: true }];
  assert.equal(assess(approval, capture, next).pass, false);
});

test("refuses dry runs, post-score anchor approval, duplicate rows and review omissions", () => {
  const { approval, capture } = envelope();
  capture.mode = "dry-run";
  assert.throws(() => assess(approval, capture), /never count as release evidence/u);
  capture.mode = "live-capture";
  approval.approvedAt = "2026-12-18T12:15:00Z";
  capture.anchorApprovalSha256 = sha256(JSON.stringify(approval));
  assert.throws(() => assess(approval, capture), /fixed before scoring/u);
  approval.approvedAt = "2026-12-18T12:00:00Z";
  capture.anchorApprovalSha256 = sha256(JSON.stringify(approval));
  const review = human(capture);
  review.pairs.push(review.pairs[0]);
  assert.throws(() => assess(approval, capture, review), /Duplicate reviewed pairs/u);
  review.pairs.pop();
  review.pairs.shift();
  assert.throws(() => assess(approval, capture, review), /Missing or incomplete human judgment/u);
});
