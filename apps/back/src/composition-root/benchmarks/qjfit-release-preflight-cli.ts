import "reflect-metadata";
import { readFileSync } from "node:fs";
import { buildOfflinePreflight } from "./qjfit-release-preflight.js";

try {
  if (process.argv.length > 2) throw new Error("This offline command only accepts the repository's fixed fixture");
  const fixture = new URL("../../../../../docs/benchmarks/qjfit-release/corpus.v1.json", import.meta.url);
  const result = await buildOfflinePreflight(readFileSync(fixture, "utf8"));
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
} catch (error) {
  console.error(error instanceof Error ? error.message : "QJFit release preflight failed");
  process.exitCode = 1;
}
