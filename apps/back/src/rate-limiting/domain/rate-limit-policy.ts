// PRD §3.2.2: 2 match requests per IP per calendar day.
export const MAX_MATCH_REQUESTS_PER_DAY = 2;

// Each upload flow bounds repeated PDF/DOCX parsing independently of match attempts.
export type CvUploadPurpose = "preview" | "match";
export const MAX_CV_UPLOADS_PER_MINUTE = 10;
export const CV_UPLOAD_WINDOW_MS = 60_000;
