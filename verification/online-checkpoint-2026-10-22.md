# Online guest freeze and magnifier removal — 22 October 2026

Root cause: createOutpost wrote an own `assaultMission: undefined` property for
ordinary infantry. The snapshot validator allows an absent optional value;
structuredClone preserves it, and Firebase set() rejects the entire checkpoint
with `contains undefined ... state.outposts.0.assaultMission`. Publication then
kept failing after settlement, while the guest predicted its last received state.

Ordinary settlement now omits this property. The checkpoint wire adapter validates
first, then removes undefined fields from a separate JSON copy after telemetry
compatibility adaptation. This also covers old restored engine states. Local
simulation, archives, match rules and Firebase access rules are preserved.
Checkpoint read/subscribe errors are surfaced; receiving metadata advances only
after successful hydration. Host publication failures show one notice until a
successful write, and retain the existing automatic retry.

Removed the lens renderer and layout from both GameScene and BrigadeScene.
The source capture, dragged-state latch and target square remain; no battlefield
layout changes. Gesture code no longer depends on lens visibility.

Verification:
- 7 regression tests use the real Firebase SDK, offline and pinned to a closed
  localhost emulator endpoint. They reproduce SDK rejection of the old payload
  and pass host-to-guest cache round-trips after settlement, another order,
  subsequent movement, and another settlement. Blue/red hosts, legacy/V1/V2
  match formats, old/new telemetry support, and viewer-local state are covered.
- 9 gesture tests, 5 snapshot validation tests and 12 Firebase schema tests pass.
- TypeScript check passes.
- Browser QA with both rendered player views: movement, settlement, another order,
  reversed creator sides, target-cell feedback and no magnifier.

Limit: offline SDK and local two-view QA do not constitute a live Firebase server
permissions test or a match between two authenticated phones. No Firebase rule
migration is part of this release.
