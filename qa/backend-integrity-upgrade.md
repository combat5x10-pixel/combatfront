# Backend integrity upgrade — B1–B9

Implementation checkpoint: 2026-12-01, based on КОМБАТ v188. No production API writes, publication, migration execution, commit or push were performed by this package. The release owner performs the integrated release gate and publication.

| Item | Implemented behavior | Main files | Acceptance and boundaries |
|---|---|---|---|
| B1 | Recognized exact headquarters orders and early-artillery enemy settings have a local execution path before the model key/message allowance can block them. It retains profile CAS and the existing transactional chat receipt. Ordinary discussion still uses the model; mixed tactical requests keep the normal model merge when available, with an explicit partial local reply when unavailable. | `server/brigade-advisor.mjs`, `server/enemy-advisor.mjs` | No key + exhausted allowance, duplicate receipt, all nine actual battalion settings, discussion-only, healthy mixed speed/tactics and attachment ownership tested. This is the existing deterministic command vocabulary, not a claim that arbitrary prose is executable without a model. |
| B2 | Missing enrichment fields no longer erase stored analysis. Newer analysis revisions replace old revisions coherently; same-revision keyed evidence and string limitations merge. Incompatible recorded behavior versions/fingerprints return 409. Existing known battle outcomes cannot be replaced by an enrichment. Existing CAS retries and separate notes remain intact. | `server/report-storage.mjs` | Late brigade investigation, nested enemy debrief, provenance, old snapshot resend, limitations and explicit newer revision tested. Provenance conflicts are visible, not manufactured into a merged proof. An intentional correction to an existing outcome requires a separately designed correction workflow. |
| B3 | New chat turns persist SHA-256 of canonical semantic request data. Only transport metadata is excluded. Changed text, attachment, quote, map, settings version/profile or situation with the same receipt ID conflicts before model execution. | `server/messenger-archive.mjs`, SQL 0022 | Exact retry invokes one handler; altered semantic requests return 409. Pre-migration receipts retain compatibility through their stored text/attachment checks; the complete original request cannot be reconstructed retroactively. |
| B4 | Staff and enemy catalogs use metadata-only SQL projections, deterministic keyset cursors, bounded pages and optional query filtering. Existing pickers traverse all metadata pages rather than silently stopping at 100/250 reports. Full report bodies remain explicit reads by ID. | `server/report-catalog.mjs`, `src/game/reportCatalog.ts`, report handlers and client callers | 350-report traversal with timestamp ties, no payload/body fields, no duplicates and owner isolation tested. Current pickers aggregate metadata pages in memory; they are not yet a virtualized infinite-scroll interface. |
| B5 | Root package implements account-owned monotone read cursors; this package integrates GET/POST receipt dispatch, Worker exports and Drizzle schema. Network package supplies authenticated route/body size handling. | `server/messenger-archive.mjs`, `scripts/emit-worker.mjs`, `db/schema.ts`; root SQL 0023 and receipt modules | Root owns the two-device/offline receipt tests and client synchronization. Existing read-only GET behavior is preserved. |
| B6 | Report primary storage and memory/registry/service delivery intents commit in one transaction. Each consumer has a revision hash, bounded lease, retry count and backoff. Successful delivery is idempotent. Late expired workers requeue the latest revision for convergence. Appended notes also persist their memory intent atomically. | `server/report-projections.mjs`, `server/report-storage.mjs`, report handlers, SQL 0022, Academy work hook | Failed consumer/retry, duplicate save, transaction rollback, note delivery outage and expired worker race tested. The report remains the source of truth; derived data may lag until bounded maintenance runs. `serviceReview.created` remains available to the existing summons notification. No new external schedule was created. |
| B7 | Registry rows retain explicit source and verification state; legacy/client/imported rows are unverified. A separate verified filter excludes them and legacy aggregate counters. Client inputs cannot grant verification or overwrite a trusted row. UI explains the distinction without changing historical results. | `server/player-registry.mjs`, `src/game/playerRegistry.ts`, `src/ui/playerRegistry.ts`, SQL 0022 | Forged client `server_verified` does not enter the verified filter. This establishes the trust boundary; it does not invent a server-authoritative result producer or deliver general anti-cheat. The verified view is empty until a trusted producer supplies such results. Championship results were not rewritten. |
| B8 | Training replay upload computes the same canonical checksum as the existing revision-2 client format before storing a block. Existing immutable generations, count validation and manifest CAS remain in place. | `server/training-replays.mjs`, Worker checksum bundle | Changed frame with unchanged valid-looking checksum is rejected before any put; replay cloud round-trip/conflict/resume regressions pass. This detects accidental corruption, not malicious game-result fabrication; full recording checksum is still checked by the reader. |
| B9 | Ordinary VSP and public-registry GETs do not migrate/import/create/advance cases. Bounded explicit/background maintenance performs legacy work, with persisted cursors and idempotent writes. Registry sync POST also advances a small import batch. | `server/service-investigations.mjs`, `server/player-registry.mjs`, `server/report-projections.mjs`, Academy work hook | GETs tested with a DB wrapper rejecting every mutation. Maintenance covers owner scope, a racing explanation, stable cursor, a new/deleted report between pages and bounded legacy pages. Missing outbox schema reports a structured unavailable diagnostic; other storage errors propagate. This statement concerns the audited VSP/registry endpoints, not every historical helper in the application. |

## Migration and composition

- Additive SQL 0022 adds the chat intent hash, registry source/verification fields and report projection outbox. Existing published migrations are unchanged.
- SQL 0023 and its client receipt implementation belong to the root package. This package provides the matching `messengerReadReceipts` schema mapping and Worker exports.
- Worker composition includes catalog/projection functions, canonical replay checksum and the network package's `measureNetworkRequest`; root workshop-project hooks are preserved.
- Migration journal/snapshot metadata and full release migration checks belong to the root package.

## Focused validation

All focused tests use synthetic local data and the repository's no-network harness. Model responses in legacy dialogue tests are fixtures; no model service was contacted.

| Suite filter | Last focused result |
|---|---:|
| `backend-integrity` | 12 / 12 |
| `messenger-archive` | 17 / 17 |
| `player-registry` | 11 / 11 |
| `service-investigations` | 35 / 35 |
| `training-replay-cloud` | 7 / 7 |
| `report-strength` | 10 / 10 |
| `brigade-advisor-v44` | 7 / 7 |
| `brigade-chat-v46` | 8 / 8 |
| `artillery-early-order` | 7 / 7 |
| `commander-delegation` | 5 / 5 |
| `service-review-lifecycle` | 3 / 3 |
| `online-report-attachments` | 2 / 2 |

The three older report-handler SQLite fixtures now implement real transactional `batch`; tests retain their ownership, timing, quote, evidence and lifecycle assertions. Service GET-migration tests now invoke explicit maintenance and separately assert that GET does no work. The artillery test retains actual settings/engine coverage and checks model schema/context in a separate genuine discussion-only request.

The root release gate remains authoritative for the complete integrated code after all agents' final changes. A real iPhone, production-cloud failure injection and a competitive-authority implementation were not exercised here.
