# Online report attachments — 5 November 2026

Production at 07:36 Kyiv: POST `/api/brigade/reports` returned 503 for
52–65 KB requests, while GET for `3NRG` returned 404. This was not the
large online-brigade checkpoint issue repaired in version 145.

The online Комбат room generator uses four characters. Report validators,
chat selectors and replay mirrors incorrectly required five. In addition,
the Worker composer omitted `reportProblemDetails` from the shared schema
exports. A validation rejection therefore became an unhandled ReferenceError,
masked as a retryable room-connectivity error.

The new compiled-Worker test reproduced 503 instead of 400 on the unmodified
version-145 build. The fixed build passes the same test, including four-character
report upload, duplicate upload, reading, annotations, group and personal chat,
quoted report context, persisted conversation, idempotent response recovery,
conflicting identity rejection and cross-account denial. Model responses are
mocked; tests make no external or paid requests.

All report consumers now share the same safe four-to-140-character identity
validation; conversation/session IDs retain their own constraints. Existing
battle identities are preserved. Schema exports are discovered by the build
instead of maintained as an incomplete hand-written list. The report attachment
scenario is mandatory in `verify:release` on both source and composed Worker.
Unexpected route errors log request ID, route and exception type without report
contents, and report failures no longer claim a room connection error.

No database migration or history rewrite. The previously retryable outbox
entries remain eligible for normal upload when the client reconnects.
Production player-device interaction is not simulated by the automated tests.
