# Online performance repair — 27 November 2026

Based on stable v186 source `90aa4d1917f9f76b8f0d1ec29c79382f3271dad0`.
The separate strategic redesign is not included.

## Changes

- Battalion checkpoints no longer wait for the Firebase artillery-schema probe
  (up to 1500 ms). Unknown capabilities use the existing conservative format;
  durable archive callers still await the probe.
- Remove one redundant deep clone when preparing a Firebase checkpoint. Wire
  payloads remain identical for both schema capabilities and terrain versions.
- Share hosted-room metadata requests throughout their lifetime, including
  responses slower than the former 800 ms cache window. Start freshness after
  completion and do not let an old failure evict a newer request.
- Hosted checkpoint polls use the last received tick. Unchanged responses are
  `null`, without selecting/decoding/re-encoding the snapshot. Authorization and
  legacy unconditional reads remain in force.
- Brigade live synchronization and replay uploads can proceed independently.
  A live checkpoint includes every unacknowledged frame and event, including
  same-tick replacements, together with its exact acknowledged block manifest.
  A single archive upload job runs at a time. Terminal checkpoints wait for the
  full archive; an oversized backlog waits without rewinding the host state.

## Verification

- `tests/online-checkpoint.test.ts`: both host sides, terrain versions, old and
  new Firebase schemas, full wire equivalence, source/payload independence.
- `tests/online-network-performance.test.ts`: blocked schema lookup, capability
  expiry/failure, slow-request deduplication and conditional polling cadence.
- `tests/workshop-room-network.test.ts`: real SQLite route integration,
  unchanged and newer ticks, old clients, malformed cursors and access control.
- `tests/brigade-online-start.test.ts`: real SQLite and archive route integration;
  two live checkpoints succeed while replay storage is blocked, reconnection
  reconstructs exact history, failed storage does not reset the host, stale jobs
  release their slot, terminal publication waits, and oversized tails recover.
- `tests/brigade-replay-network.test.ts`: all pending history, inclusive boundary,
  independent manifest and inherited supply-channel reconstruction.
- `node scripts/benchmark-online-checkpoint.mjs --baseline=90aa4d1`: paired
  checkpoint CPU comparison with byte-identical payload hashes. This measures
  packet preparation, not device FPS or Internet round-trip latency.
- Required release gate: `npm run verify:release`, covering the full suite,
  build, immutable migrations, Worker verification and full-state/replay runtime
  equivalence to the repository's required baseline.

## Limits

No change to simulation frequency, game balance, AI, map quality or recording
fidelity. During slow archive uploads, live snapshots carry a larger pending
history window to preserve reconnection. The existing saved-state byte budget
remains enforced. The tests reproduce adverse network timing locally; they are
not a measurement of the user's phone, connection or last production match.
