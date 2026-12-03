// PRD §3.2.2: 2 match requests per IP per calendar day.
export const MAX_MATCH_REQUESTS_PER_DAY = 2;

// Previewing parses a PDF/DOCX but must never consume the daily match quota.
// A short fixed window caps the CPU/memory cost of repeated previews while
// leaving room for normal open/close/retry interactions.
export const MAX_PREVIEW_REQUESTS_PER_MINUTE = 10;
export const PREVIEW_WINDOW_MS = 60_000;
