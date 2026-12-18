import { z } from "zod";
import type { IncrementalMatch } from "../../../../domain/incremental-match.js";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const incrementalSchema = z.object({
  expectedRevision: digest,
  evaluatedOfferDigests: z.array(digest).max(1000),
}).strict();
export function parseIncrementalMatch(value: unknown): IncrementalMatch | undefined {
  if (value === undefined) return undefined;
  let parsed = value;
  if (typeof value === "string" && value.length <= 70_000) {
    try { parsed = JSON.parse(value); } catch { /* Zod rejects malformed JSON. */ }
  }
  const input = incrementalSchema.parse(parsed);
  return { ...input, evaluatedOfferDigests: [...new Set(input.evaluatedOfferDigests)].sort() };
}
