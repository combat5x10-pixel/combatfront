# Multiplayer admission rollout

`MULTIPLAYER_MAX_SESSIONS` defaults to **0 / disabled**. The production default
must remain off until the queue is tested in the closed staging Site. This
setting limits admission of new client tabs, not registered accounts or units.

## Runtime contract

- `GET /api/admission` is a public, uncached configuration read, without DB/auth.
  The client caches successful config for 60 seconds. A first config outage
  blocks only new online entry, showing retry/cancel; it never silently opens
  admission. Offline play and ongoing fights do not depend on this request.
- `POST /api/admission` takes a Firebase bearer token and JSON
  `{ "action": "claim", "sessionId": "<random tab UUID>" }`. Actions `heartbeat`
  and `release` share that shape. The tab ID is a random per-page identity and is
  also sent as `x-combat-session` on authenticated gameplay HTTP requests.
- Enabled mode verifies the existing Firebase account verifier. Claims run in a
  D1 transaction: FIFO queue, capacity-checked grant, 180-second renewable lease,
  90-second waiting-ticket expiry, at most four pending/active tabs per account.
- Client renews admitted leases every 45 seconds. Waiting clients poll every
  five seconds and can cancel. Only an explicit online action starts admission;
  idle lobby no longer subscribes to Firebase waiting-room listings.
- Only HTTP room create and NEW-member join enforce the lease. Existing members,
  commands, sync, archival, and replay access are not denied by a lease failure.
  Existing admitted leases remain renewable if the configured limit is lowered.
- Release is requested on cancelling room selection, returning to the lobby,
  and leaving a battle scene. The waiting→battle transition retains the lease.
  Waits are bound to scene/account and explicit cancellation; late responses
  cannot revive a canceled lease or release a successor. Only explicit online
  scene transitions transfer the heartbeat; other navigation releases it.
  A new tab identity prevents delayed releases deleting a later claim. Abrupt
  browser closure releases via lease expiry.

## Cap-two staging protocol

On the existing private staging Site only, enable `MULTIPLAYER_MAX_SESSIONS=2`
and deploy the same build with migration 0027. Use the same private Site access
header as other load tests; keep credentials in memory, never logs. The staging
auth wrapper may inject different synthetic verified UIDs, but its results do
not establish real Firebase login behavior.

1. Three clients with distinct UIDs and UUIDs POST `claim` concurrently.
   Exactly two should be admitted, one waits with position 1.
2. With the appropriate `x-combat-session`, first two clients create/join rooms.
   Third client's attempted new room must return 429.
3. Release one admitted lease. The waiting client claims again and is admitted.
   A newer ticket cannot jump ahead while the earlier ticket remains live.
4. A different UID cannot use or release another UID's session. Missing/expired
   headers cannot create a new room when enabled. GET config needs no auth.
5. Continue a room while delaying/losing heartbeat responses. Its commands,
   sync and replay remain operational; a reduced cap blocks new entry only.
6. Let a lease and waiting ticket expire; confirm reclamation. Browser test
   cancellation, reload, duplicate tabs, account changes, lobby→waiting→battle,
   finish→end, return to lobby, and preserved room recovery.

Run the production server tests with
`TEST_FILTER=multiplayer-admission npm test`; they execute the real SQL against
SQLite with atomic batches, including concurrent claims and owner isolation.
This verifies the algorithm, not Cloudflare capacity or browser interaction.

## Firebase boundary

Standard Firebase rooms use the admission UI before ordinary new-entry actions,
but Firebase security rules cannot consult D1 leases. This is **not a hard
Firebase connection cap**: older clients, existing-room recovery, and other
Firebase reads can establish connections independently. Do not describe it as
enforcement of the Spark 100-connection quota. A strict Firebase-wide limit needs
a separate compatible Firebase-backed authorization/proxy design and rollout;
keep that distinct from this HTTP room-admission control.
