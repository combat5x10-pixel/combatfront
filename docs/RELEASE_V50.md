# v50 — Unlimited replays during testing

Replays and battle analysis now open immediately after a recording loads, without entitlement, quota or journal-sync access requests. Removed the blocking access screen, daily allowance counters and replay-related Premium promotions from results, replay analysis and battle history.

The server access endpoint returns unlimited review status and no longer reads or spends review grants. Existing exhausted quotas and an unavailable quota database cannot block access. Account and record ownership checks remain for remote requests; map and mission entitlements are unchanged. The old quota helper/table remain inactive for a possible later monetization decision.

Regression checks cover more than three reviews, exhausted historical quotas, missing quota DB, retained ownership checks and removal of client-side entitlement gates.
