import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";

export type MatchAttemptDecision = RateLimitDecision & (
  | { readonly allowed: false }
  | { readonly allowed: true; readonly refund: () => Promise<number> }
);

export interface RateLimiterPort {
  reserve(ip: string, now: Date): Promise<MatchAttemptDecision>;
}
