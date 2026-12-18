/**
 * DI tokens for application-layer ports and use cases. Infrastructure may
 * depend on these (to bind/inject them); this file must never import from
 * infrastructure.
 */
export const PORT_TYPES = {
  Logger: Symbol.for("Logger"),
  FetchRunsRepository: Symbol.for("FetchRunsRepository"),
  FetchLogsRepository: Symbol.for("FetchLogsRepository"),
  JobsRepository: Symbol.for("JobsRepository"),
  FetchSource: Symbol.for("FetchSource"),
  NormalizeAndPersistJobsUseCase: Symbol.for("NormalizeAndPersistJobsUseCase"),
  ExecuteFetchRunLifecycleUseCase: Symbol.for(
    "ExecuteFetchRunLifecycleUseCase",
  ),
  FetchFreshness: Symbol.for("FetchFreshness"),
  FetchLock: Symbol.for("FetchLock"),
  EnsureFreshJobPoolForSignatureUseCase: Symbol.for(
    "EnsureFreshJobPoolForSignatureUseCase",
  ),
  CvTextExtractor: Symbol.for("CvTextExtractor"),
  RateLimiter: Symbol.for("RateLimiter"),
  CvUploadRateLimiter: Symbol.for("CvUploadRateLimiter"),
  MatchTicketStore: Symbol.for("MatchTicketStore"),
  CreateMatchRequestUseCase: Symbol.for("CreateMatchRequestUseCase"),
  PreviewCvTextUseCase: Symbol.for("PreviewCvTextUseCase"),
  GetMatchTicketUseCase: Symbol.for("GetMatchTicketUseCase"),
  ScoringProvider: Symbol.for("ScoringProvider"),
  ScoringCapacity: Symbol.for("ScoringCapacity"),
  EmbeddingProvider: Symbol.for("EmbeddingProvider"),
  ScoreMatchCandidatesUseCase: Symbol.for("ScoreMatchCandidatesUseCase"),
  ScoreMatchCandidatesOptions: Symbol.for("ScoreMatchCandidatesOptions"),
} as const;
