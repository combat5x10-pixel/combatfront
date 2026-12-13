# Lobby viewport regression

Open `http://terminal.local:4173/qa/lobby-fit.html` using the supervised Sites preview.
This Vite development entry is excluded from the production build. It embeds the
real lobby in a same-origin iframe, using the existing `terminal.local`-only QA
mode to avoid account and backend operations.

Choose a viewport and toggle the saved-battle fixture, then run the check. The
fixture cycles all five map selectors and all four difficulty radios. It checks
scroll overflow, horizontal overflow, clipped map copy and controls below the
navigation. Safe areas are simulated by assigning the same space to the scroll
container and navigation that CSS `env()` reserves on iOS. The viewport dimensions
are CSS pixels; this is a Chrome layout check, not an actual Safari device run.

Validated on 2026-09-15, with and without the saved-battle button:

| Viewport | Top / bottom safe area | States | Failures |
| --- | --- | --- | --- |
| 414 × 896 | 44 / 34 | 40 | 0 |
| 390 × 844 | 47 / 34 | 40 | 0 |
| 375 × 812 | 44 / 34 | 40 | 0 |
| 375 × 667 | 20 / 0 | 40 | 0 |
| 320 × 568 | 20 / 0 | 40 | 0 |
| 360 × 640 | 0 / 0 | 40 | 0 |
| 414 × 736 | 0 / 0 | 40 | 0 |

The 414 × 896 forest lobby was also inspected visually with the user's displayed
nickname. An additional 20-state check at 320 × 568 with that nickname and the
saved-battle button passed. Main controls stay at least 44px tall. On the shortest
screens the map description remains available in the briefing; the lobby keeps
the map preview, selected name and briefing action visible.
