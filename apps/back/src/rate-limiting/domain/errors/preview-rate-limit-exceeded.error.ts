export class PreviewRateLimitExceededError extends Error {
  constructor(public readonly resetAt: Date) {
    super("Too many CV preview requests. Please try again shortly.");
    this.name = "PreviewRateLimitExceededError";
  }
}
