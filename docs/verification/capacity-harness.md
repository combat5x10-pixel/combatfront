# Reproducible capacity checks

The harness measures actual Brigade and Workshop room handlers with deterministic synthetic rooms. It can compare a pinned baseline checkout with a candidate checkout on isolated D1/R2 staging or a local SQLite adapter. It does not certify real-player CCU. Ordinary Firebase RTDB games, real Firebase token verification, browser rendering, host gameplay simulation during the measurement, paid AI, reconnect storms, production limits, and other account workloads remain outside this benchmark.

## Files and prerequisites

`scripts/capacity/build.mjs` builds the runner and optional standalone private Worker. `prepare-staging.mjs` copies a chosen checkout plus the harness into the existing isolated Sites project. `runner.ts` runs one workload. `matrix.mjs` runs a finite, resumable plan and writes machine-readable results and a Markdown comparison. `support.mjs` supplies bounded-memory metrics and SLO evaluation; `fixture-config.mjs` pins the seed/settings.

Use Node 24, dependencies installed with the repository lockfile, and sufficient memory for precomputing a 60-second real simulation trajectory. The isolated project is `appgprj_6b171e5d01788191ab77c0d1afeb29d5`. Its hosting metadata must retain separate `DB` and `REPLAYS` bindings and private audience. Never point it at production bindings. The scripts do not publish or schedule future jobs.

The Worker requires both the platform private-site authorization and `LOADTEST_KEY`. Only synthetic `loadtest-v193-*` identities are accepted. Gameplay authentication is injected after the separate test gate. HTTP allows only dedicated `kombat-capacity-*.nickolafeldman.chatgpt.site` HTTPS origins, rejects redirects, and uses the managed proxy with an honest application User-Agent. Secrets are passed through hidden stdin or environment, never command arguments or result files.

## Build matching baseline and candidate

Choose a clean source checkout for each build. The current published baseline is commit `3228bca3facff31a8fef2d5988e60202924cf0a8` (v193). An exported archive can use an explicit `--sourceCommit`; otherwise Git HEAD is read. Every build fingerprints the actual source contents, including migrations, and rejects concurrent source changes. The commit alone does not identify a dirty candidate; `sourceHash` does.

```sh
node scripts/capacity/build.mjs --source=/absolute/baseline-checkout --sourceCommit=3228bca3facff31a8fef2d5988e60202924cf0a8 --out=/tmp/capacity-baseline
node scripts/capacity/build.mjs --source=/absolute/candidate-checkout --out=/tmp/capacity-candidate
```

A runner validates the private target's fixture identity, source hash, and schema. HTTP also requires an explicit expected source hash. Build and target must match. Baseline uses `--wire=legacy`; candidate uses `--wire=packed` only when that source supports the new wire protocol. Operation cadence is otherwise identical.

To prepare the existing staging checkout for the owner's normal source save/publish flow:

```sh
node scripts/capacity/prepare-staging.mjs --source=/absolute/baseline-checkout --sourceCommit=3228bca3facff31a8fef2d5988e60202924cf0a8 --staging=/workspace/sites/kombat-capacity-v193
```

This replaces reproducible fixture source files, copies the actual migration journal/SQL, builds `dist/server/index.js`, and copies Sites metadata to `dist/.openai`. It never migrates through a request endpoint or deletes D1/R2 records. For a different authorized project, update the exact project guard deliberately before use. `build.mjs --fixtureOut=<dist> --hosting=<isolated hosting.json>` can also build artifacts without copying source. Publishing remains an explicit separate operation.

## First 60-second comparison

Start with the exact same five rooms and two players per room before considering larger tests. Deploy the pinned baseline, run the baseline command, then deploy the candidate and run with its matching runner/hash and `--wire=packed`.

```sh
node /tmp/capacity-baseline/runner.mjs --transport=http --url=https://kombat-capacity-v193-dec07.nickolafeldman.chatgpt.site --expectedSourceHash=REPLACE_WITH_BUILD_JSON_HASH --targetLabel=baseline --wire=legacy --mode=brigade --rooms=5 --players=2 --seconds=60 --maxRps=20 --timeoutMs=30000 --setupConcurrency=4 --credentialsStdin=true --out=/absolute/results/baseline-5x2-60s.json
```

With a TTY, stdin echo is disabled before reading one JSON line: `{"key":"…","bypass":"…"}`. The bypass value is the Sites service token. Environment alternatives are `LOADTEST_KEY` and `SITES_SERVICE_TOKEN`. No credentials belong in profile files.

A local functional check exercises real handlers and actual migrations with no network:

```sh
node /tmp/capacity-candidate/runner.mjs --transport=direct --mode=brigade --wire=packed --rooms=1 --players=2 --seconds=2 --maxRps=10 --out=/absolute/results/local-smoke.json
TEST_FILTER=capacity-harness npm test
```

The local database has one SQLite worker thread and a D1-compatible adapter. Its timing and RPS must not be reported as Cloudflare capacity.

## Matrix, stage gates and resumable soak

A profile JSON contains runner path, source hash, origin, wire protocol and optionally SLO thresholds. To compare two simultaneously available deployments:

```json
{
  "baseline": {"runner":"/tmp/capacity-baseline/runner.mjs","sourceHash":"BASELINE_HASH","origin":"https://kombat-capacity-baseline.nickolafeldman.chatgpt.site","wire":"legacy","keyEnv":"BASELINE_LOADTEST_KEY","tokenEnv":"BASELINE_SITES_TOKEN"},
  "candidate": {"runner":"/tmp/capacity-candidate/runner.mjs","sourceHash":"CANDIDATE_HASH","origin":"https://kombat-capacity-candidate.nickolafeldman.chatgpt.site","wire":"packed","keyEnv":"CANDIDATE_LOADTEST_KEY","tokenEnv":"CANDIDATE_SITES_TOKEN"}
}
```

```sh
node scripts/capacity/matrix.mjs --profiles=/absolute/profiles.json --plan=quick --out=/absolute/results/quick
node scripts/capacity/matrix.mjs --profiles=/absolute/profiles.json --plan=stages --targets=candidate --out=/absolute/results/stages
node scripts/capacity/matrix.mjs --profiles=/absolute/profiles.json --plan=soak --targets=candidate --rooms=5 --players=2 --out=/absolute/results/soak
node scripts/capacity/matrix.mjs --profiles=/absolute/profiles.json --plan=soak --targets=candidate --rooms=5 --players=2 --out=/absolute/results/soak --resume=true
```

These are immediate finite processes, not future scheduling. A four-hour soak runs only when that explicit command is started. `--credentialsStdin=true` reads a per-profile credential object instead of environment variables, e.g. keys `baseline` and `candidate`, each containing `key`/`bypass`.

| Plan | Room concentrations | Duration per run |
| --- | --- | --- |
| quick | 5 × 2 players, baseline then candidate | 60 seconds |
| stages | 20 players: 10 × 2 / 1 × 20; 50: 25 × 2 / 5 × 10; 100: 50 × 2 / 5 × 20 | 20 minutes |
| workshop | 20 / 50 / 100 players, always 2 per room | 20 minutes |
| soak | Explicit rooms/player count, default 5 × 2 | 4 hours |

A custom `--planFile` accepts objects `{id, mode, rooms, players, seconds, maxRps}` for other room counts or 30-minute stages. The default counts above are players, not rooms.

The orchestrator never escalates after a failed SLO. It finishes an already selected same-load baseline/candidate pair to permit a fair comparison. The atomic checkpoint records each run; `--resume=true` skips completed passing runs and refuses a changed profile/plan/source hash. Failed runs require explicit `--retryFailed=true`. Interrupted in-progress runs restart with new synthetic identities; a restarted workload is not a continuous uninterrupted soak. Ten-second progress files preserve counters even if the process is killed. SIGINT/SIGTERM cancels transport and prevents new setup/verification calls.

## Fixture and operation cadence

The fixture ID is `kombat-v193-capacity-r2`, seed `1932026`. A gated initializer updates only the seed (and Workshop host side) of a synthetic owner's waiting room before joining/starting. No table creation or migration occurs in a request handler. Room setup is bounded to four concurrent rooms by default, maximum eight; it is outside timing.

Brigade starts with nine sectors, 300 troops/sector, 1500 reserve, exam difficulty, real snapshots aged 30 seconds. Each player polls every 1100 ms; host sync/replay tasks each run every 1200 ms; nonhosts submit commands every five seconds. This is 3.68485 scheduled requests/s per two-player room or 23.64848 per twenty-player room.

Workshop uses the flat map with four 100-troop placements, 300 reserve per side and a real trajectory aged 60 seconds. Guest checkpoint reads run every 500 ms, host checkpoints every 200 ms, host move reads every 350 ms. Each user has metadata watchers at 3/4 seconds sharing a cache, presence at 5 seconds and connection updates at 10 seconds; guest commands are five seconds apart. Nominal 11.82381 operations/s includes metadata cache hits, so it is an upper schedule rate rather than a promised HTTP count.

There is one in-flight request per periodic task. Busy tasks skip elapsed slots, mirroring client backpressure. Skips count as degradation even with no HTTP errors. Host simulation runs before timing; the same representative real trajectory is reused across rooms. Runs over 60 seconds cycle that trajectory with increasing outer tick/time. Such runs test backend persistence and traffic over time, not an actual four-hour battle or successful application of player commands.

## Results and acceptance thresholds

Default acceptance is error rate ≤1%, skipped slots ≤5%, HTTP p95 ≤1200 ms, Worker p95 ≤250 ms, scheduler lag p95 ≤100 ms, and delivery of every accepted command. These are explicit test thresholds, not a guarantee of playability or an inferred public concurrency limit. Supply a profile `slo` object to change them transparently.

A run stops early after 20 failures or >5% errors after 30 attempts. It also stops after three consecutive ten-second checks, starting at 30 seconds, with cumulative skipped rate >50%. An SLO failure at a completed smaller stage prevents escalation. Exit codes: 0 passed; 2 request/correctness/setup failure; 3 SLO failure. Missing cloud server timing prevents a pass.

- HTTP latency includes the runner's Internet/proxy path. `serverMs` is handler wall time from Server-Timing.
- `databaseMs` sums elapsed D1 awaits, including network/queue waits, not just SQL CPU. New native `databaseSqlMs`/`databaseExecutionMs` and their sample counts are separate when available; missing metadata stays unknown.
- Throughput divides completed responses by the measured window including in-flight completion. Verification traffic is excluded. Transport errors/timeouts retain latency and endpoint failure counts.
- `scheduling` records due/started/skipped per task. Latency of sent requests cannot hide skipped work.
- Timed command delivery and eventual delivery after final drain are separate. Receipt/version/tick monotonicity checks run throughout. The test does not apply submitted commands to future simulation snapshots or measure command-to-state latency.
- A bounded readback verifies the content hashes of up to three persisted replay blocks for up to three sampled rooms; by default one room is sampled. A final manifest sync/readback is verification work outside measured throughput.
- Reservoir percentiles retain at most 16384 observations per metric and flag approximation; counts, means and maxima remain exact. Ten-second progress and RSS measurements support long-run inspection without unbounded latency arrays.

Treat sustained cadence, semantic correctness, traffic growth, native database timing and resource/account limits together. A fast local run or zero-error cloud run alone is insufficient to announce a safe public player count.

## Separate admission smoke

After capacity measurement, the owner may set `MULTIPLAYER_MAX_SESSIONS=2` on the isolated staging fixture and run:

```sh
node scripts/capacity/admission-smoke.mjs --url=https://kombat-capacity-v193-dec07.nickolafeldman.chatgpt.site --expectedSourceHash=CANDIDATE_HASH --credentialsStdin=true --out=/absolute/results/admission-cap2.json
```

Use an otherwise idle dedicated fixture: outstanding leases from an interrupted run may occupy its two slots until expiry. An accepted create with a lost response has an unknown room code; this script cannot claim to clean up that unknown room. Unexpected successful creates with a received code are tracked and closed even when the rejection assertion fails.

The script first verifies the exact source identity and cap value, then makes at most 35 requests. Three concurrent identities must yield exactly two leases. A queued identity cannot create a room or steal another lease; release must admit the waiting identity. Existing room reads and commands must continue after lease release. Cleanup releases only leases created by these synthetic identities and leaves their test room through the normal owner endpoint. No history is deleted. It never sets an environment variable or publishes a fixture. Cancellation sends no new cleanup writes; leases naturally expire. Expiry itself is an offline regression-test case, not a 180-second delay in this bounded smoke.
