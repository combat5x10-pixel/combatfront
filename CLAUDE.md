# Battle City — Project Memory

> Historical prototype notes. This file's original content below describes the
> early Battle City implementation and is not a current architecture inventory.
> For the active KOMBAT project, read `AGENTS.md`, `README.md`, and
> `deployment/SOURCE_REPOSITORY.md`, then inspect the current code. The current
> source is the Sites repository for `combat-sector-5x10-test`, not the old
> `nickolafeldman/battle-city` GitHub line. Current hosting includes a Worker,
> D1 and R2; Firebase remains in use for authentication and multiplayer.

## Stack
- **Frontend**: Pixi.js v8 (TypeScript) + Vite
- **Realtime**: Firebase Realtime Database (moves sync)
- **Hosting**: Firebase Hosting (planned)
- **PWA**: manifest.json + sw.js (portrait, fullscreen)

## Engine layer (`src/engine/`)
- `app.ts` — boots Pixi `Application` + creates a separate 2D canvas for game-mechanic rendering. Exposes `AppHandles` with `resizeViewport(w,h)`, `showPixi()`, `showGame()`, `dpr`. Only one canvas is visible at a time.
- `scene.ts` — `Scene` interface: `mount(ctx, data)`, `unmount()`, optional `update(dt)`.
- `sceneManager.ts` — registry + `goTo(name, data)`. Owns a single Pixi-ticker subscription that drives the active scene's `update`.
- `ui.ts` — `makeText`, `makeButton` helpers (Pixi `Text`, `Graphics`-backed buttons with `setLabel`/`setBg`).

## Rendering strategy
- Menu scenes (Lobby/Waiting/End) → Pixi `Container` graph on the Pixi canvas.
- GameScene → uses the **2D game canvas** (`AppHandles.gameCanvas`) directly. Each frame: reset transform to DPR scale, `clearRect`, translate by `topBarH`, call `mechanic.render(ctx, state, w, fieldH)`.
- HTML overlays (HUD, panels, modals) are absolute-positioned over the active canvas.
- DOM event listeners in scenes are AbortController-tied (one per mount).

## Module boundary: `@core` vs shell
- `src/core/` — framework-agnostic game logic. No DOM, no Firebase, no scenes.
  - `src/core/types.ts` — Side, GameMove, payload types, MechanicId, M2Mode, GridCell, PlayerAction, IMechanic
  - `src/core/mechanics/mechanic1`, `mechanic2` — full game mechanics
  - `src/core/index.ts` — public barrel: exports types + `mechanic1`, `createMechanic2`
  - **Caveat:** `hud.ts` inside each mechanic still touches DOM (`document.getElementById`). Pending follow-up: extract HUD adapters to shell.
- Shell (`src/engine`, `src/firebase`, `src/scenes`, `src/ui`, `src/game/session.ts`) — Pixi + Firebase + DOM.
- TS path alias: `@core/*` → `src/core/*` (configured in `tsconfig.json` + `vite.config.ts`).

## Key files
- `src/core/types.ts` — game-domain types (Side, GameMove, IMechanic, …)
- `src/types.ts` — shell-only types (Room, PlayerPresence, WaitingRoom, Scene*Data)
- `src/firebase/config.ts` — Firebase init (user must fill in their config)
- `src/firebase/rooms.ts` — createRoom, joinRoom, onRoomStatus, onOpponentPresence
- `src/firebase/moves.ts` — sendMove, onOpponentMove
- `src/main.ts` — boots Pixi app (`bootApp`), registers scenes, `goTo('lobby')`
- `src/scenes/LobbyScene.ts` — create/join room UI
- `src/scenes/WaitingScene.ts` — player 1 waits, shows room code
- `src/scenes/GameScene.ts` — placeholder, Firebase pipeline wired up
- `src/scenes/EndScene.ts` — win/lose screen
- `src/ui/qrOverlay.ts` — QR share button + overlay (showButton/hideButton/show/hide)
- `public/manifest.json` — PWA manifest (fullscreen, portrait)
- `public/sw.js` — basic cache-first service worker

## Game flow
- Player 1: createRoom → WaitingScene (shows code) → status='playing' → GameScene
- Player 2: joinRoom (sets status='playing') → GameScene directly
- End: setRoomFinished → EndScene

## Sync model
- Game state lives on clients (deterministic simulation, port from v1)
- Firebase only used for moves: `rooms/{code}/moves/{id}`
- `onOpponentMove` filters by side and timestamp > subscription time

## Orientation
- Game is **portrait** (540×960)
- CSS `@media (orientation: landscape)` shows #portrait-warning overlay
- PWA manifest has `"orientation": "portrait"`

## UI overlays (HTML, over canvas)
- `#room-input-overlay` — join room flow (enter 4-char code)
- `#qr-overlay` — QR code for current URL, with canvas + close button
- `#qr-btn` — floating button (bottom-right), shown/hidden per scene
- `#portrait-warning` — shown when device is in landscape

## Game module (src/core/mechanics/mechanic1/)
- `config.ts` — GRID (10×16 portrait) + CONFIG constants
- `game-types.ts` — GameState, Base, Artillery, Outpost, Column, Projectile
- `init.ts` — initGameState(mySide): GameState
- `update.ts` — updateGameState(state, dt) + public actions: deployTroops, fireArtillery, moveArtillery, upgradeOutpost + applyOpponent* for Firebase sync
- `render.ts` — renderGameState(ctx, state, w, h) via raw canvas 2D
- `bot.ts` — BotCtx, createBotCtx(), updateBot(state, bot) — bot AI for offline mode
- `hud.ts` — showHud, hideHud, updateHud — HTML HUD management
- `input.ts` — worldToGrid, handleDrag, handleTap, onDragMove, clearDrag — input handling
- `index.ts` — mechanic1 IMechanic implementation (wires all of the above)

Note: `src/game/session.ts` remains in `src/game/`.

## Portrait layout (10×16 grid, 540×960)
- Row 0: Red artillery (random col), moves horizontally
- Rows 2-3: Red bases (4 tiles, centered)
- Rows 4-11: Battle zone
- Rows 12-13: Blue bases (4 tiles, centered)
- Row 15: Blue artillery (random col), moves horizontally
- Columns (troops) move vertically between sides

## Controls (GameScene input)
- Drag from own base → release on target cell = deploy troops
- Tap on own artillery row = move artillery to that column (X)
- Tap on enemy territory = fire artillery (if ready)
- Double-tap own outpost = upgrade

## Bot AI (src/mechanics/mechanic1/bot.ts)
- `BotCtx` — strategy + timestamps; create with `createBotCtx()`, tick with `updateBot(state, bot)`
- Bot plays as 'red' in offline mode; strategy updates every 5s (defensive/balanced/aggressive)
- Actions (every 1s): deploy troops, fire artillery, upgrade outpost, reposition art

## Troop percent panel
- HTML `#troop-panel` — fixed bottom bar, 52px, shown only during GameScene
- Buttons 25/50/75/100% update `gameState.troopPercent`
- Canvas field height = engine.drawHeight - 52 (GameScene.PANEL_H)

## TODO / Next steps
- Add disconnect overlay (opponent presence)
- Add presence heartbeat (updatePresence every 5s)
- Create Firebase project + fill config.ts
- Generate placeholder icons (icon-192.png, icon-512.png)
