import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";

// Return the visitor's remaining balance for the day when the refund settles.
export type RefundMatchAttempt = (settledAt: Date) => Promise<number | undefined>;

export type MatchAttemptDecision =
  | (RateLimitDecision & { readonly allowed: false })
  | {
    readonly allowed: true;
    readonly remaining?: number;
    readonly resetAt: Date;
    readonly refund: RefundMatchAttempt;
  };

export interface RateLimiterPort {
  reserve(ip: string, now: Date): Promise<MatchAttemptDecision>;
}
