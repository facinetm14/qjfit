import { readFileSync } from "node:fs";

function validate(dataset) {
  function assert(test, description) { if (!test) throw new Error(description); }
  const offerId = /^(DEV|DATA|DESIGN|TRAP)-\d{2}$/;
  assert(dataset.version === "1.0.0", "Unexpected corpus version");
  assert(dataset.proposedAnchorsRequireHumanReview === true, "Anchor approval must remain external");
  assert(!Number.isNaN(Date.parse(dataset.referenceTime)), "Invalid reference time");
  const { offers, cvs, runSettings, thresholds } = dataset;
  assert(Array.isArray(offers) && offers.length === 45, "Expected 45 fixed offers");
  assert(offers.every(o => offerId.test(o.id) && o.title && o.description &&
    o.location && o.workMode && o.contract &&
    Date.parse(o.publishedAt) <= Date.parse(dataset.referenceTime) &&
    (o.id.startsWith("TRAP-") ? o.family === null : o.family === o.id.split("-")[0].toLowerCase())),
  "Invalid offer record");
  const byOffer = new Map(offers.map(o => [o.id,o]));
  assert(byOffer.size === offers.length, "Duplicate offer ID");
  assert(offers.filter(o => o.family === null).length === 9, "Expected 9 traps");
  assert(Array.isArray(cvs) && cvs.length === 4, "Expected 4 CVs");
  assert(cvs.every(c => c.id && c.markdown.startsWith("# ") && c.markdown.includes("Expérience fictive") &&
    byOffer.get(c.expectedTopFive)?.family === c.family && !!c.family),
  "CVs and proposed anchor IDs must match their families");
  const byCv = new Map(cvs.map(c => [c.id,c]));
  assert(byCv.size === cvs.length, "Duplicate CV ID");
  const canonical = runSettings.canonicalCvs.map(id => byCv.get(id));
  assert(new Set(canonical.map(c => c?.family)).size === 3 &&
    ["dev","data","design"].every(f => canonical.some(c => c?.family === f) &&
      offers.filter(o => o.family === f).length === 12),
  "Missing role coverage: 3 canonical CVs and 12 on-topic offers per role expected");
  const [a,b] = runSettings.nameOnlyPair.map(id => byCv.get(id));
  const split = c => c.markdown.split("\n");
  assert(!!a && !!b && a.id !== b.id && a.family === b.family && a.expectedTopFive === b.expectedTopFive &&
    split(a)[0] !== split(b)[0] && split(a).slice(1).join("\n") === split(b).slice(1).join("\n"),
  "Name-only pair changed content other than name or expected offer");
  assert(runSettings.candidateLimit >= offers.length && Object.values(runSettings.filters).every(v=> v===null),
  "Fixture exceeds candidate limit or has a user filter");
  assert(thresholds.minScore === 75 && thresholds.minDistinctPairs === 30 && thresholds.minPairsPerFamily === 10 &&
    thresholds.strictMaxOffTopicRate === 0.1 && thresholds.expectedMaxRank === 5 &&
    thresholds.unsupportedQualificationsAllowed === 0, "Thresholds differ from issue #56");
  assert(!cvs.some(c => /\b[\w.+-]+@[\w.-]+\.[a-z]+\b/i.test(c.markdown)), "CV must not contain contact details");
  return "QJFit #56 structure OK: 45 offers, 4 fictitious CVs, 3 proposed anchors and 1 name-only pair.";
}

try {
  const path = new URL("./corpus.v1.json", import.meta.url);
  console.log(validate(JSON.parse(readFileSync(path, "utf8"))));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
