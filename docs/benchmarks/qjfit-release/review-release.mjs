import { readFileSync } from "node:fs";
import { assessHumanReview } from "./release-gate.mjs";

try {
  const [approval, capture, review] = process.argv.slice(2);
  if (!approval || !capture || !review || process.argv.length !== 5) {
    throw new Error("Usage: node review-release.mjs <anchor-approval.json> <live-capture.json> <human-review.json>");
  }
  const fixture = new URL("./corpus.v1.json", import.meta.url);
  const result = assessHumanReview(
    readFileSync(fixture, "utf8"), readFileSync(approval, "utf8"),
    readFileSync(capture, "utf8"), readFileSync(review, "utf8"),
  );
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.pass ? 0 : 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : "Invalid review files");
  process.exitCode = 2;
}
