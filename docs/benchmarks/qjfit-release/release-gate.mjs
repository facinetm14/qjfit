import { createHash } from "node:crypto";

export function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function requireFact(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizedJson(value) {
  if (Array.isArray(value)) return value.map(normalizedJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, normalizedJson(value[key])]));
  }
  return value;
}

function sameJson(left, right) {
  return JSON.stringify(normalizedJson(left)) === JSON.stringify(normalizedJson(right));
}

function clock(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/u.test(value) ? Date.parse(value) : NaN;
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function uniqueBy(rows, key, label) {
  requireFact(Array.isArray(rows), label + " must be an array");
  const map = new Map(rows.map(row => [key(row), row]));
  requireFact(map.size === rows.length, "Duplicate " + label);
  return map;
}

function qualificationKey(qualification) {
  requireFact(nonEmpty(qualification.skill), "Qualification has no name");
  requireFact(nonEmpty(qualification.excerpt), "Qualification has no exact excerpt");
  return JSON.stringify([qualification.skill, qualification.excerpt]);
}

/**
 * Verify a human-reviewed real capture behind a separate, preapproved process.
 * This module performs no scoring, provider request or production connection.
 */
export function assessHumanReview(rawCorpus, rawApproval, rawCapture, rawReview) {
  const corpus = JSON.parse(rawCorpus);
  const approval = JSON.parse(rawApproval);
  const capture = JSON.parse(rawCapture);
  const review = JSON.parse(rawReview);
  const digest = sha256(rawCorpus);
  requireFact(corpus.version === "1.0.0" && corpus.offers?.length === 45 && corpus.cvs?.length === 4 &&
    corpus.thresholds?.minScore === 75 && corpus.thresholds?.minDistinctPairs === 30 &&
    corpus.thresholds?.minPairsPerFamily === 10 && corpus.thresholds?.strictMaxOffTopicRate === 0.1 &&
    corpus.thresholds?.expectedMaxRank === 5 && corpus.thresholds?.unsupportedQualificationsAllowed === 0,
    "Unexpected benchmark corpus or thresholds");
  requireFact(capture.mode === "live-capture" && nonEmpty(capture.provider) && !/stub|mock|simulat|dry.?run/iu.test(capture.provider),
    "Offline or simulated scores never count as release evidence");
  requireFact(/^[0-9a-f]{40}$/u.test(capture.sourceCommit ?? "") && nonEmpty(capture.model), "Missing source commit or exact model");
  requireFact(approval.corpusSha256 === digest && capture.corpusSha256 === digest,
    "Approval and capture must use the exact frozen corpus bytes");
  requireFact(nonEmpty(approval.approvedBy) && clock(approval.approvedAt) < clock(capture.startedAt),
    "Human anchors must be fixed before scoring");
  requireFact(capture.anchorApprovalSha256 === sha256(rawApproval), "Capture refers to a different anchor approval");
  requireFact(review.captureSha256 === sha256(rawCapture) && nonEmpty(review.reviewedBy) &&
    clock(capture.startedAt) <= clock(capture.finishedAt) && clock(capture.finishedAt) <= clock(review.reviewedAt),
    "Human review must be tied to the exact completed capture");
  requireFact(sameJson(capture.runSettings, corpus.runSettings) && capture.referenceTime === corpus.referenceTime,
    "Run settings or reference time differ from the approved fixture");
  requireFact(nonEmpty(capture.generationSettings?.fingerprint), "Missing generation-settings fingerprint");

  const cvs = uniqueBy(corpus.cvs, row => row.id, "fixture CVs");
  const jobs = uniqueBy(corpus.offers, row => row.id, "fixture offers");
  const canonical = new Set(corpus.runSettings.canonicalCvs);
  const [nameA, nameB] = corpus.runSettings.nameOnlyPair;
  const [cvA, cvB] = [cvs.get(nameA), cvs.get(nameB)];
  requireFact(Boolean(cvA && cvB) && nameA !== nameB && cvA.family === cvB.family &&
    cvA.markdown.split("\n")[0] !== cvB.markdown.split("\n")[0] &&
    cvA.markdown.split("\n").slice(1).join("\n") === cvB.markdown.split("\n").slice(1).join("\n") &&
    canonical.has(nameA) && !canonical.has(nameB), "Invalid name-only control fixture");
  requireFact(canonical.size === 3 && new Set([...canonical].map(id => cvs.get(id)?.family)).size === 3 &&
    [...canonical].every(id => ["dev","data","design"].includes(cvs.get(id)?.family)), "Invalid canonical role coverage");

  const anchors = uniqueBy(approval.anchors, row => row.cvId, "approved anchors");
  requireFact(anchors.size === canonical.size &&
    [...canonical].every(id => anchors.has(id) && jobs.get(anchors.get(id)?.offerId)?.family === cvs.get(id)?.family),
    "Each canonical CV needs one pre-approved, matching-family offer");
  const cases = uniqueBy(capture.cases, row => row.cvId, "capture CVs");
  requireFact(cases.size === cvs.size && [...cvs.keys()].every(id => cases.has(id)), "Missing or unexpected CV in capture");
  const judgments = uniqueBy(review.pairs, row => JSON.stringify([row.cvId,row.offerId]), "reviewed pairs");

  const failures = [];
  const metrics = { canonicalPairs: 0, reviewedNameVariantPairs: 0, offTopicPairs: 0, unsupportedQualifications: 0,
    byFamily: { dev: 0, data: 0, design: 0 }, anchors: {} };
  const expectedRows = new Set();
  for (const [id, cv] of cvs) {
    const recorded = cases.get(id);
    requireFact(recorded.finalCvSha256 === sha256(cv.markdown), "Final CV does not match the fixed CV: " + id);
    requireFact(recorded.collected === jobs.size, "Did not inject the full fixed catalogue for " + id);
    requireFact(sameJson(recorded.filters, corpus.runSettings.filters), "Variant changed the search filters for " + id);
    const ranking = uniqueBy(recorded.ranking, row => row.offerId, "ranked jobs for " + id);
    requireFact(Array.isArray(recorded.ranking) && recorded.ranking.every(offer =>
      jobs.has(offer.offerId) && Number.isFinite(offer.score) && offer.score >= 0 && offer.score <= 100),
    "Invalid ranked records for " + id);
    const expected = anchors.get(id === nameB ? nameA : id)?.offerId;
    const rank = recorded.ranking.findIndex(row => row.offerId === expected) + 1;
    metrics.anchors[id] = { expected, rank: rank || null };
    if (rank === 0 || rank > 5) failures.push(id + ": preselected offer is absent or not in top 5");

    for (const [offerId, offer] of ranking) {
      if (offer.score < 75) continue;
      const key = JSON.stringify([id, offerId]);
      expectedRows.add(key);
      if (canonical.has(id)) {
        metrics.canonicalPairs += 1;
        metrics.byFamily[cv.family] += 1;
      } else {
        metrics.reviewedNameVariantPairs += 1;
      }

      const judgment = judgments.get(key);
      if (!judgment || typeof judgment.offTopic !== "boolean" ||
          judgment.allDisplayedQualificationsReviewed !== true || !Array.isArray(judgment.qualifications) ||
          (judgment.offTopic && !nonEmpty(judgment.offTopicReason))) {
        requireFact(false, "Missing or incomplete human judgment for " + id + " / " + offerId);
      }
      if (canonical.has(id) && judgment.offTopic) metrics.offTopicPairs += 1;
      const reviewed = uniqueBy(judgment.qualifications, qualificationKey, "reviewed qualification checks");
      const displayedEvidence = uniqueBy(offer.skillEvidence, qualificationKey, "displayed skill evidence");
      if ([...displayedEvidence.keys()].some(evidence => !reviewed.has(evidence))) {
        failures.push(id + " / " + offerId + ": displayed evidence was not fully reviewed");
      }
      for (const [qkey, qualification] of reviewed) {
        if (!cv.markdown.includes(qualification.excerpt) || !displayedEvidence.has(qkey) ||
            qualification.levelSupported !== true) metrics.unsupportedQualifications += 1;
      }
    }
  }

  requireFact(judgments.size === expectedRows.size && [...judgments.keys()].every(key => expectedRows.has(key)),
    "Review rows do not exactly match the >=75 evidence set");
  if (metrics.canonicalPairs < 30) failures.push("Fewer than 30 distinct canonical CV–offer pairs at >=75");
  for (const [family, count] of Object.entries(metrics.byFamily)) {
    if (count < 10) failures.push(family + ": fewer than 10 canonical pairs at >=75");
  }
  if (metrics.canonicalPairs === 0 || metrics.offTopicPairs * 10 >= metrics.canonicalPairs) {
    failures.push("Off-topic rate must be strictly below 10%");
  }
  if (metrics.unsupportedQualifications > 0) failures.push("At least one attributed qualification is not supported");
  return { pass: failures.length === 0, metrics, failures };
}
