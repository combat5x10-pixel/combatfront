# Academy visual lessons — 2026-10-21

Implemented in the existing Sites project, without changing battlefield viewport geometry or AI policy/admission rules.

- Four current lesson families have authored, explicitly labelled schematic examples: artillery preservation, flank interception, concentration, reconnaissance/approach. Each has a yellow intent arrow, individual order arrows, orthogonal schematic movement, step controls, conditions and alternative decisions. This explains the existing curriculum; it does not claim that a commander has learned an authored coordinate sequence.
- Every newly executed exercise and tournament bout records actual engine positions at one-second intervals and all returned orders. Full verification battles retain the same trace. Already-running old checkpoints start recording at their true continuation time. No historical movement is synthesized.
- Frames/orders are moved into account-owned `academy_history` chunks in the same guarded D1 transaction as the account reference. Ongoing work resumes after compaction, without changing checkpoint integrity for gameplay state. Terrain appearance is frozen with the trace. Reading a replay is read-only and owner scoped.
- Lesson views expose before/after pairs, rejected attempts, regression controls, full controls and ongoing runs. Championship and benchmark pages link to their saved recordings. Viewers load six chunks at a time; archived jobs can be paginated explicitly. No whole archive download on page load.
- The viewer identifies the learner's side and shows paired troop losses and gun integrity. A spectator sees both sides; the UI explicitly says this is not the commander's knowledge. It does not infer unsupported tactical motives or classify deviations from the example as mistakes.

Validation:

- TypeScript check passed.
- Academy test sweep: 118 passed initially; five failures were limited to fixture assumptions about the integrity payload and absence of transactional `batch` in a fake database. Updated those fixtures for visual archival. The affected championship suite (9 tests) and queue suite (15 tests) then passed.
- Three new tests passed: deterministic real-engine trace/resume and late recording; SQLite transactional archival, owner isolation, rollback and unchanged resumed game; rejected before/after evidence and schematic bounds.
- Browser QA with an isolated synthetic account and actual local engine exercise: inline steps, animated playback, expanded view, before/after selection, time scrub, and last-page boundary. Layout inspected at 390 × 844 CSS pixels. This was a browser check, not a physical iPhone test or inspection of live owner training records.

Limits: illustrative lessons describe the four current training families. Actual recordings appear as new work runs. Existing completed trials without recorded positions cannot be visually replayed. Compact playback samples actual positions rather than reconstructing intervening movement; all recorded commands are retained.
