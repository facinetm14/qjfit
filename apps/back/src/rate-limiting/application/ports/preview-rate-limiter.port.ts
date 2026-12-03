import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";

/**
 * Throttles CV preview parsing independently of the daily match quota, so a
 * visitor can inspect their text without spending an attempt while still
 * bounding repeated PDF/DOCX parsing from one IP.
 */
export interface PreviewRateLimiterPort {
  consume(ip: string, now: Date): Promise<RateLimitDecision>;
}
