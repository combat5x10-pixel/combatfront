# v49 — Persistent messenger archive

Every successful brigade and enemy dialogue is now stored server-side under the verified Firebase account. Messages are grouped by chat and conversation session; enemy mode, difficulty and selected officer have separate histories. Opening the messenger creates a new session on first send. Continuing an archived conversation reuses its session and recent context without applying old orders.

Each chat offers **Архив** with dated sessions, literal case-insensitive search (including Cyrillic), paginated messages, and **Продолжить разговор**. Maps, reply quotes, speaker names and report snapshots are preserved. Report snapshots retain their original content even when the source report is subsequently updated. Search covers message/quote text and attached report content.

The server saves the user message before the model call, then appends replies and accepted-order confirmations transactionally. Failed model requests remain in the archive as the user message plus an error entry. IDs prevent duplicate execution of an identical request. D1 queries are parameterized and owner-scoped; archived conversation content stays separate from gameplay directives. Storage errors are surfaced and do not silently drop user input.

Previously discarded in-memory conversations cannot be recovered. Future player-to-player messaging must integrate the same archive UI with participant-authorized server writes when that messaging is introduced; no player chat delivery is added in this release.

Validation: SQLite-backed regression tests cover persistence, attachments, owner/thread isolation, all enemy difficulty keys, long histories, search, failure handling and authenticated routing. TypeScript and production build checked. Browser preview unavailable in this environment.
