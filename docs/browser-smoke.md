# Local browser smoke gate

Run against a running **local** Vite app, with a disposable Chromium context:

```sh
npm run verify:browser -- --url=http://127.0.0.1:5173/ --executable=/usr/bin/chromium --module=/absolute/path/to/playwright/index.mjs --output=artifacts/browser-smoke
```

If Playwright is installed in this project, omit `--module`. If its browser is installed, omit `--executable`. This script never installs dependencies. Non-local URLs are refused. Outgoing requests to other origins and all mutation requests are blocked, and service workers are disabled. `?qa=` loads existing local fixtures through actual scene implementations.

`report.json` includes the source digest, revision/working tree, viewport, screenshots, page exceptions, console errors and per-case outcomes. Exit status is nonzero for FAIL or BLOCKED. Missing browser/runtime is BLOCKED, never PASS. A run that stops early lists only cases actually attempted. The release checker remains a separate code/build gate; its pass does not imply a browser pass.

Automated cases include a new real local training: issue a drag order, observe field troops, open/close the menu, end that training, and open its actual saved replay with the command event. The local QA replay fixture is restricted to QA01–QA03 and TRAIN-QA01; new TRAIN IDs read their actual local archive. Automated cases also cover three viewport sizes, native nickname/room modal focus and Escape, briefing navigation, explicit invitation confirmation, registry filtering and return position/focus, real replay playback progress, the result fixture and profile navigation, failed scene module recovery to lobby, and a visible retryable error for a failed messenger module.

Named result/replay fixtures do not prove a completed battle or server persistence; the separate local-battle-cycle case proves only its local lifecycle. The report explicitly excludes physical iOS/Android, an authenticated invitation through Google sign-in, two-client multiplayer/reconnect/results, live Academy conflicts and paid generation. Those require a separate named staging/device run with its own evidence. The script does not use or modify the owner's account.

`qa/lobby-fit.html` remains a manual layout fixture. It enumerates the currently rendered map and difficulty cycles with bounds and a startup deadline. Its CSS safe-area and continuation controls are synthetic and must not be reported as a physical phone test.
