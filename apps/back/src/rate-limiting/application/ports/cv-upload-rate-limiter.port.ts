import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";
import type { CvUploadPurpose } from "@rate-limiting/domain/rate-limit-policy.js";

export interface CvUploadRateLimiterPort {
  consume(purpose: CvUploadPurpose, ip: string, now: Date): Promise<RateLimitDecision>;
}
