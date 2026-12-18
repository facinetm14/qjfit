CREATE TYPE "JobSourceEvidence" AS ENUM ('UNVERIFIED', 'LISTING_PRESENT', 'PROVIDER_CONFIRMED_OPEN', 'PROVIDER_CONFIRMED_CLOSED');
CREATE TABLE "job_source_occurrences" (
  "jobId" TEXT NOT NULL,
  "source" TEXT NOT NULL CHECK ("source" IN ('france-travail', 'wttj-rss')),
  "sourceOfferId" TEXT NOT NULL,
  "publicUrl" TEXT,
  "evidence" "JobSourceEvidence" NOT NULL DEFAULT 'UNVERIFIED',
  "observedAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "job_source_occurrences_pkey" PRIMARY KEY ("source", "sourceOfferId"),
  CONSTRAINT "job_source_occurrences_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "job_source_occurrences_jobId_idx" ON "job_source_occurrences"("jobId");

-- Legacy rows have an identifier, not verified evidence that the listing is open.
-- Do not copy unvalidated URLs or synthesize an observation at migration time.
INSERT INTO "job_source_occurrences" ("jobId", "source", "sourceOfferId", "observedAt")
SELECT "id", "source", "sourceJobId", "fetchedAt"
FROM "jobs"
WHERE "source" IN ('france-travail', 'wttj-rss') AND "sourceJobId" IS NOT NULL AND "sourceJobId" <> '';
