# ADR 0023 — Withdraw France Travail from the runtime

**Status:** Accepted (24 December 2026).

The API provider declined the current QJFit usage. Remove the connector, OAuth client and deployment credentials from the runtime. Only an explicitly configured, authorised WTTJ RSS feed can collect live data; without one, refresh fails safely and the fictional example stays available. This decision supersedes the France Travail-specific upstream portions of ADR 0021 and earlier source assumptions, not the on-demand orchestration itself.

Existing database migrations and historical rows are preserved. Queries exclude rows with France Travail as primary source or any recorded occurrence from that source (mixed provenance cannot safely be separated); duplicate search must not reuse withdrawn rows. Old Redis analyses and query-freshness identities expire naturally under the old namespace. Saved client rankings no longer surface withdrawn offers, and the scoring ledger is not reused when filtering a historical snapshot.

No existing API credentials are used or revoked here. The operator should remove obsolete secrets separately. A verified, authorised replacement feed is required for a live search on a clean installation.
