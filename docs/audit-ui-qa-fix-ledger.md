# UI/QA audit fix ledger

Implementation is in the shared Комбат checkout. No commit, deployment, production mutation or paid generation was performed by this workstream.

| Finding | Implemented behavior | Evidence so far | Boundary |
|---|---|---|---|
| UI-01 | Account + commander + mode + map tactic drafts, persist after edits and before context/navigation change, restore separately from assigned tactic. Assigned version/content fingerprint conflict blocks save/verify until explicit review/rebase. Discard is explicit. Storage failure keeps a tab-memory draft and visible reload warning. | `tests/ui-quality.test.ts`: scoped persistence, malformed input, quota fallback, differing server base fingerprints. TypeScript check. | Real authenticated Academy save/conflict flow not exercised by this workstream. In-memory fallback does not survive reloading the tab. |
| UI-02 | Scene mount failure cleans partial scene/stage, stops battle background exclusion and offers Retry with same payload or Lobby. Obsolete failure cannot replace a newer scene. Deferred module failure now also has Lobby exit. | Real `SceneManager` tests for partial failure/retry/newer navigation; existing deferred scene tests. Browser module-failure case added. | Browser run owned by root; a browser may retain a failed module import until page reload. Lobby exit remains available. |
| UI-03 | Registry sources resolve independently; 2.5 seconds gives a slow message and Retry without discarding the original response. Source activation, account and request serial guard late answers. Registry opts out of the lower-level profile timeout too. | Production observer tests for slow success, error, abort and stale activation. TypeScript. | No claim about current live network latency. |
| UI-04 | Registry preserves per-account/per-mode filter, scroll and focused opener across rerenders and replay return. Empty filter has its own message. | Browser registry → actual replay controls → return checks added. | Long-history and real-device visual inspection depends on browser evidence. |
| UI-05 | Typed missing/error/incomplete/invalid/pending-sync/cancelled statuses; invalid chunk/checksum/manifest and missing chunks distinguished. Missing replay offers read-only Retry in the same scene. Local pending archive gets a visible upload notice. | Replay suite 82 passed; status regression assertion; TypeScript. | Network/archive read failures use real runtime status. No fabricated frames or resimulation. |
| UI-06 | Chat import failure is visible adjacent to the entry, role=status; busy button reenables; next attempt clears prior visible error. | Real-page chunk-failure smoke case intercepts actual messenger JavaScript and checks visible message + enabled button. | Browser run owned by root. |
| UI-07 | Semantic callsign button; common dialog semantics, Tab loop, Escape and opener-focus restoration for nickname/room/QR/brigade selection. Brigade promises cancel on scene abort. Waiting Cancel is native DOM in the same logical rectangle. Game menu integration applied by network workstream. | TypeScript; real-page keyboard/focus cases for 3 viewports + game menu Escape. | This is not a full screen-reader certification or physical phone test. |
| UI-08 | Room-specific `?battle=CODE` links, QR target, copy-code and share-link controls. Code captured before auth and kept in tab session storage for up to 30 minutes. After auth, lobby presents explicit Join confirmation; opening a link does not join. Invalid code errors appear in the modal. | URL validation/expiry/auth-handoff storage unit tests; real-page explicit confirmation case. | Authenticated Google redirect roundtrip requires a separate staging/account run. |
| QA-01 | Fail-closed actual-page Chromium harness, disposable local-only contexts, screenshots/state/console/page exceptions, source digest/revision. A real local training path issues a command, observes troop movement, ends through standard UI, opens its actual saved recording. Named fixture replay cannot replace a newly played TRAIN ID. Manual layout fixture now bounds startup and enumerates actual map/difficulty cycles. | `tests/local-qa-archive.test.ts` (2): unnamed QA replay is missing without storage; production host with `?qa` still requires auth. `node --check` harness. Browser execution delegated to root. | Separate browser gate, not implied by build pass. Physical devices, two authenticated network clients and paid generation are NOT RUN here. |

Additional integration: authored-map prebattle diagnostics use the selected scenario and actual offline seed, or label possible artillery starts when the online seed is not yet available. The advisory allows Continue, Constructor or Cancel. It does not change accepted map terrain, geometry, game rules or permission to play. Diagnostic helper is owned/tested by the map workstream.

## Checks completed by this workstream

- `TEST_FILTER=ui-quality npm test`: 8 passed.
- `TEST_FILTER=deferred-scene npm test`: 5 passed.
- `TEST_FILTER=replay npm test`: 82 passed.
- `TEST_FILTER=local-qa-archive npm test`: 2 passed.
- `npx tsc --noEmit`: passed after latest local-QA changes.
- `git diff --check`: passed before final QA-only additions; root release gate checks final shared tree.
- `node --check scripts/verify-browser-smoke.mjs`: passed.

Browser command and scope are documented in `docs/browser-smoke.md`. Final browser receipt and full shared release receipt are root-owned; the entries above do not predeclare their outcome.
