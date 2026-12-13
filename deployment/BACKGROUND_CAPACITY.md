# Background work admission

Migration `0028_background_work_slots.sql` adds scheduling metadata. Existing
Academy jobs, checkpoints, compute credits, match results and replay data are
unchanged. Apply migrations before enabling the environment setting.

| Setting | Meaning |
|---|---|
| `ACADEMY_GLOBAL_WORK_LIMIT=2` | At most two leased Academy work quanta across this Site database. Valid range 0–8. Unset or 0 disables this additional cap for rollback. |
| `ACADEMY_BUSY_SESSION_THRESHOLD=10` | Optional: reduce new background admission to one worker while at least ten multiplayer admission leases are active. Requires `MULTIPLAYER_MAX_SESSIONS>0` and migration 0027. Unset means no pressure query. |

Foreground continuation, scheduled continuation, post-battle work and radio
wakeups use the same global gate plus the existing per-account lease. The radio
dispatch must pass the Worker environment to `wakeBattleRadio(db, uid, env)`.
Already running work is not cancelled when pressure rises or the cap is lowered.
The cap applies to bounded background quanta, not ordinary reads, chat responses,
interactive player-game actions or all database requests.

Waiting tickets are keyed by account. Polling preserves order; acquisition uses
one atomic conditional SQL update including capacity and FIFO checks. A worker
that completes rejoins after waiting accounts. A failed worker releases both
leases; a process that disappears holds its global slot for at most two minutes.
A stale release cannot clear a successor's token. The existing per-job version
and idempotency checks remain responsible for durable progress.

Tickets whose client has not retried for two minutes no longer reserve a queue
position. This does not delete jobs: the next normal request or scheduled call
resumes the saved work and rejoins the queue. No new polling loop or scheduler is
created. Existing hourly championship scheduling and explicit user pauses remain
unchanged. The default 6-second / scheduled 25-second envelopes and hard engine
step budgets remain unchanged; lease lifetime is not a battle time limit.

When global capacity is busy, `runAcademyWork` returns
`{completed:false, reason:'global-capacity'}` without loading or advancing the
Academy. Maintenance does not increment its completed-run counter for this case.
Read-only maintenance diagnostics expose `maintenance.backgroundQueue` with
running/waiting counts and the selected account's state; no tokens or other
account identifiers are included.

Verification: `TEST_FILTER=background-work-scheduling npm test`,
`TEST_FILTER=academy-work-lease npm test`, and
`TEST_FILTER=institution-maintenance npm test`. These are SQLite correctness and
integration checks, not a measured cloud capacity guarantee.
