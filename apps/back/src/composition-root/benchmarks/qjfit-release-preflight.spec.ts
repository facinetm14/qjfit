import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildOfflinePreflight } from "./qjfit-release-preflight.js";

describe("fixed corpus release preflight", () => {
  it("injects all fixed job IDs for every synthetic CV without contacting a provider", async () => {
    const raw = readFileSync(resolve(__dirname, "../../../../../docs/benchmarks/qjfit-release/corpus.v1.json"), "utf8");
    const network = jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network forbidden in preflight"));
    try {
      const result = await buildOfflinePreflight(raw);
      expect(result.mode).toBe("dry-run");
      expect(result.releaseEvidence).toBe(false);
      expect(result.cases).toHaveLength(4);
      expect(result.cases.every(row => row.collected === 45 && row.report.evaluated > 0 &&
        row.report.evaluated === row.ranking.length && row.ranking.every(offer => !offer.skillEvidence.length) &&
        typeof row.proposedAnchorReached === "boolean" && row.matchingFamilyReached <= row.report.evaluated)).toBe(true);
      const base = result.cases.find(row => row.cvId === "cv-dev");
      const variant = result.cases.find(row => row.cvId === "cv-dev-nom-b");
      expect(base?.ranking).toEqual(variant?.ranking);
      expect(base?.finalCvSha256).not.toBe(variant?.finalCvSha256);
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });
});
