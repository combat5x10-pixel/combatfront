# v140 — unread reset and compact badges

- Global server/client unread floor: 2026-11-02 13:48:06 UTC. Historical messages
  remain in active conversations and archives. No per-first-login reset and no
  deletion of user data. Later incoming messages still count while a player is away.
- SQL ordinary-chat counts, institution counts (active + archived), and lobby
  preview selection all enforce the same boundary. Existing read cursors still work.
- Waiting human championship fixtures get a new inbox-v2 invitation once. Both
  work processing and notification-only polling use the same deduplication key.
  The polling path persists via account CAS, respects notifications-off, and
  doesn't require background learning or advance the match.
- Badge is absent at zero, and measures 20–29 × 20 CSS px for 1/12/72/99+ in
  isolated browser QA at 320 and 390px. Explicit contact text-column selector
  replaces the former last-child selector that stretched/revealed badges.

Validation:
- Full suite: 1678/1679 passed; the one failure was a newly updated fixture whose
  activity timestamp assignment hadn't received the shared epoch offset. Corrected
  fixture and reran inbox-state: 4/4 passed.
- Messenger unread tests after adding real API persistence coverage: 7/7 passed,
  including global reset across owners, archive preservation, pending invitation,
  deduplication after archival, muted notifications, API persistence and read cursor.
- Production build passed (tsc, Vite, emitted Worker import); diff whitespace clean.
- Browser QA: qa/unread-badges.html uses production CSS and paintContactUnread;
  zero transition removes all badge nodes at both widths. Fixture contains only
  test content and is not a Vite production entrypoint.
- Authenticated production chat interaction not performed: local main game
  requires Google sign-in. Browser checks cover isolated rendering, backend tests
  cover API/database behavior; no user messages were manually sent.
