# Brigade map responsiveness and championship strength replay

Changes:
- Decode the strategic atlas sequentially (at most two adjacent source bands plus the base), releasing temporary sources; retain the same atlas dimensions, source imagery and crop transforms.
- Cap display buffers at DPR 1.5, consistent with the ordinary battlefield. CSS field dimensions and the v82 fit remain unchanged.
- Separate the bitmap from flex sizing; coalesce resize notifications, remeasure after a view transition, avoid resetting an unchanged bitmap, restore drawing after visibility/pageshow/context restoration.
- Bound catch-up processing between complete 50 ms engine steps, returning control to rendering and input. A slow device may advance less simulated time per wall-clock second; individual orders, engine step size and rules are unchanged.
- Protect camera recovery against non-finite pinch state. Menu has a fixed non-shrinking 44 px target, a clearer icon and toggle state.
- Academy/championship replays reuse the ordinary strength chart. Counters, chart cursor and map share the selected time. New frames contain exact total troops and casualty counts; legacy frames sum recorded non-artillery quantities and explicitly disclose rounding. Missing frames remain visible gaps.

Validation:
- TypeScript passed.
- Strength tests: 33 passed (including three new Academy strength checks).
- Academy visual persistence/resume: 3 passed.
- Brigade reference layout: 6 passed.
- Strategic atlas source-memory lifecycle: 1 passed.
- Browser QA uses synthetic local battles and stubbed remote planning, no account or live game mutation. Checked 390×844 and 375×667, front/sector/neighbor transitions, resizing and menu controls. Championship graph End key moved both timelines to 12 seconds and counters from 100/100 to recorded 107/104.
- Browser is Chrome; no physical iPhone/Safari run is available. Intermittent device-specific freezes cannot be conclusively ruled out by this test.

Reproduction: supervised preview /qa/map-check-frame.html. Select the viewport, use the game controls, run «Проверить переходы», or choose «Повтор» for a short real-engine synthetic recording.
