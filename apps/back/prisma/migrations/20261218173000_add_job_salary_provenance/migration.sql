-- Old offers keep their existing salary; its origin remains unverified.
CREATE TYPE "SalaryOrigin" AS ENUM ('employer', 'platform', 'unknown');
ALTER TABLE "jobs"
  ADD COLUMN "salaryOrigin" "SalaryOrigin",
  ADD COLUMN "salarySourceKey" TEXT;
