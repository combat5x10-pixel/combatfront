# Performance regression, September 15

Changes preserve simulation timing, visibility, terrain effects, combat rules,
recording cadence, raster resolution and the lobby typography.

- DOM menus no longer run the hidden Pixi canvas. Waiting still uses Pixi;
  game and replay update subscriptions restart explicitly after DOM navigation.
- A paused offline game does not repaint its unchanged field.
- Background archive retries wait until the active battle is left. Synced
  training recordings are filtered by ID before reading any recording payload;
  pending recordings load/upload sequentially with account checks after I/O.
- A* uses numeric cell indices and per-search arrays. Tie-breaking, neighbor
  order, terrain resolver and fractional-coordinate behavior are preserved.
  Unreachable blocked/water targets are rejected immediately.

`performance-results.json` records the controlled before/after experiment:
200,000 exact routes plus 5,000 blocked cases matched, with 45.35% less CPU time
in route search. The final implementation passed 4,685 additional targeted cases.
These are CPU-host results, not iPhone FPS measurements.

`performance.html` runs against the real app in terminal.local-only QA mode and
counts Canvas2D work for five seconds. Idle lobby and offline pause now produce
zero drawing calls. Game drawing and simulation resume after the menu. Cloud
iframe throttling makes this unsuitable as a device frame-rate benchmark.
Authentication/cloud persistence are covered by source tests, not this QA fixture.

The existing suite passed 345 tests; the added direct IndexedDB key-enumeration
test then passed with all eight archive/scheduling tests. Tests cover synced
archives of 1,000 entries, sequential pending work, foreground battle deferral,
account changes during reads, concurrent sync markers and failed-upload retries.

Reproduce route equivalence and a short paired CPU sample:

```sh
node_modules/.bin/esbuild qa/pathfinding-benchmark.ts --bundle --platform=node --format=esm --loader:.webp=file --outdir=/tmp/combat-route-check
node /tmp/combat-route-check/pathfinding-benchmark.js
```

Add `--full` to the Node command for all 200,000 cell pairs. The retained reference
algorithm comes from cc406d0 and is excluded from the production build, together
with all other QA entries. No hard timing assertion is used in the normal suite.

Physical iPhone frame pacing, heat/memory after long play, and authenticated
two-device network behavior still require a device release run; this environment
does not measure those conditions.
