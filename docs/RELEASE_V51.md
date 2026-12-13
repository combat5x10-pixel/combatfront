# v51 — Battle reports in enemy conversations

The enemy channel now offers Reports and Last Battle for both battalion and brigade modes. Selected report context persists through follow-up questions; quoted messages retain their report ID, and continuing archived conversations restores the report snapshot. A visible attachment can be inspected or removed.

Battalion reports merge the account's local/cloud training journal with saved reports. Available recordings produce the existing tactical analysis from both player and opponent perspectives, including key episodes, recommendations and a bounded event log. When a replay is unavailable, the attachment clearly states that only final results are available. Reports are persisted in an account-scoped table for reuse across sessions/devices. Brigade reports use the existing owner-scoped staff report store and annotations.

The enemy advisor now receives the actual selected report, player/enemy sides, and canonical-to-local district mapping for 3/5/7/9 fronts. Reading or discussing a report never applies settings unless the player explicitly enables Apply Settings. The messenger archive stores the returned report snapshot with the conversation.

Validation: full test suite, owner/mode isolation, quoted report lookup, actual model request context for both command levels, archive snapshot preservation, missing-recording fallback, and unchanged settings during discussion. Browser preview unavailable.
