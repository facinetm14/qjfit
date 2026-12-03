import type { CvUploadPurpose } from "../rate-limit-policy.js";

export class CvUploadRateLimitExceededError extends Error {
  constructor(public readonly purpose: CvUploadPurpose, public readonly resetAt: Date) {
    super(purpose === "preview"
      ? "Too many CV preview requests. Please try again shortly."
      : "Too many CV uploads. Please try again shortly.");
    this.name = "CvUploadRateLimitExceededError";
  }
}
