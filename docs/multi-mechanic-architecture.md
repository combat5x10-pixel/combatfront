# Архітектура підтримки кількох механік

## Проблема

Зараз `GameScene.ts` жорстко зав'язаний на Механіку 1:

```
GameScene.ts
  └─ import initGameState    from '../game/init'
  └─ import updateGameState  from '../game/update'
  └─ import renderGameState  from '../game/render'
  └─ import updateBot        from '../game/bot'
  └─ import GRID             from '../game/config'
```

Якщо просто додати Механіку 2 в той же файл — отримаємо розгалужений `if (mechanic === 1) { ... } else { ... }` по всьому коду. Важко тестувати, важко розширювати.

Додатковий виклик: Механіка 2 потребує **landscape** (20×11), тоді як Механіка 1 — **portrait** (10×16). Це зачіпає навіть ініціалізацію Engine.

---

## Ціль

- `GameScene` не знає деталей жодної конкретної механіки.
- Кожна механіка — повністю ізольований модуль у своїй директорії.
- Додавання Механіки 3 у майбутньому не вимагає торкатися `GameScene`, `LobbyScene` або Firebase.

---

## Нова структура директорій

```
src/
  mechanics/
    types.ts                  ← спільний інтерфейс IGameMechanic
    mechanic1/                ← колишній src/game/ (перенесено)
      config.ts
      game-types.ts
      init.ts
      update.ts
      render.ts
      bot.ts
      hud.ts                  ← нове: HTML-маніпуляції окремо від update
      input.ts                ← нове: логіка обробки drag/tap
      index.ts                ← експортує об'єкт, що реалізує IGameMechanic
    mechanic2/
      config.ts
      game-types.ts
      init.ts
      update.ts
      render.ts
      bot.ts
      hud.ts
      input.ts
      index.ts
  scenes/
    LobbyScene.ts             ← додається вибір механіки
    WaitingScene.ts           ← без змін
    GameScene.ts              ← рефакторинг: делегує все в IGameMechanic
    EndScene.ts               ← без змін
  firebase/
    config.ts                 ← без змін
    rooms.ts                  ← без змін
    moves.ts                  ← без змін (generic)
  ui/                         ← без змін
  types.ts                    ← SceneGameData отримує поле mechanicId
  main.ts                     ← без змін
```

---

## Спільний інтерфейс `IGameMechanic`

Файл: `src/mechanics/types.ts`

```typescript
import type { Side, GameMove } from '../types'

export interface GridCell { col: number; row: number }

export interface PlayerAction {
  type: string      // 'deploy' | 'art_fire' | 'art_move' | 'upgrade' | ...
  payload: unknown
}

export interface IGameMechanic<TState, TBotCtx> {
  // ─── Метадані ──────────────────────────────────────────────────────────────
  readonly id: string                         // 'mechanic1' | 'mechanic2'
  readonly orientation: 'portrait' | 'landscape'
  readonly engineSize: { w: number; h: number } // логічний розмір ігрового поля

  // ─── Lifecycle ─────────────────────────────────────────────────────────────
  init(side: Side): TState
  update(state: TState, dt: number): void

  // ─── Рендер ────────────────────────────────────────────────────────────────
  render(ctx: CanvasRenderingContext2D, state: TState, w: number, h: number): void

  // ─── Ввід ──────────────────────────────────────────────────────────────────
  // Повертає дію або null, якщо жест не релевантний
  handleDrag(state: TState, from: GridCell, to: GridCell): PlayerAction | null
  handleTap(state: TState, cell: GridCell): PlayerAction | null
  handleDoubleTap?(state: TState, cell: GridCell): PlayerAction | null

  // ─── Бот ───────────────────────────────────────────────────────────────────
  createBotCtx(): TBotCtx
  updateBot(state: TState, bot: TBotCtx): void

  // ─── HUD ───────────────────────────────────────────────────────────────────
  showHud(side: Side): void
  hideHud(): void
  updateHud(state: TState, side: Side): void

  // ─── Firebase sync ─────────────────────────────────────────────────────────
  // Перетворює локальну дію у GameMove для відправки
  encodeMove(action: PlayerAction, side: Side): GameMove
  // Застосовує хід противника до стану
  applyOpponentMove(state: TState, move: GameMove): void

  // ─── Перемога ──────────────────────────────────────────────────────────────
  getWinner(state: TState): Side | null
}
```

Конкретні `mechanic1/index.ts` та `mechanic2/index.ts` реалізують цей інтерфейс і є єдиним публічним API своїх модулів.

---

## Як GameScene стає механіко-агностичним

`GameScene` зберігає посилання на `IGameMechanic` і делегує всі виклики:

```typescript
// GameScene.ts (спрощено)
import type { IGameMechanic } from '../mechanics/types'

export class GameScene extends ex.Scene {
  private mechanic!: IGameMechanic<unknown, unknown>
  private gameState: unknown = null

  onActivate(ctx: ex.SceneActivationContext): void {
    const data = ctx.data as SceneGameData
    this.mechanic = data.mechanic           // <── передається з LobbyScene
    this.gameState = this.mechanic.init(data.side)
    this.resizeCanvas(this.mechanic)
    this.mechanic.showHud(data.side)
  }

  onPreUpdate(_e: ex.Engine, deltaMs: number): void {
    this.mechanic.update(this.gameState, deltaMs / 1000)
    this.mechanic.updateHud(this.gameState, this.mySide)

    if (this.isOffline) this.mechanic.updateBot(this.gameState, this.botCtx)

    const winner = this.mechanic.getWinner(this.gameState)
    if (winner) void this.endGame(winner)
  }

  private handleDragEnd(from: GridCell, to: GridCell): void {
    const action = this.mechanic.handleDrag(this.gameState, from, to)
    if (!action) return
    if (!this.isOffline) {
      const move = this.mechanic.encodeMove(action, this.mySide)
      void sendMove(this.roomCode, move)
    }
  }

  private applyOpponentMove(move: GameMove): void {
    this.mechanic.applyOpponentMove(this.gameState, move)
  }
}
```

`GameScene` більше не залежить від жодного `import` з `mechanic1/` чи `mechanic2/`.

---

## Орієнтація екрану

Механіка 1 — portrait (540×960), Механіка 2 — landscape (960×540).

Excalibur дозволяє змінити роздільну здатність після ініціалізації:
```typescript
engine.screen.setResolution({ width, height })
```

`GameScene.resizeCanvas()` викликає це при активації, використовуючи `mechanic.engineSize`:

```typescript
private resizeCanvas(mechanic: IGameMechanic<unknown, unknown>): void {
  const { w, h } = mechanic.engineSize
  this.engine.screen.setResolution({ width: w, height: h })
  // Перебудувати внутрішній ex.Canvas під новий розмір
}
```

Орієнтація PWA-маніфесту залишається `portrait` — браузер дозволяє landscape через CSS `transform: rotate(90deg)` на canvas-обгортці, або через `landscape` у manifest якщо гра завжди у landscape. Це деталь реалізації, не архітектурна проблема.

---

## Firebase: узагальнений codec ходів

`moves.ts` лишається generic — він просто надсилає/приймає об'єкти `GameMove` (type + payload + side + timestamp). Механіка сама визначає значення `type` і структуру `payload` через `encodeMove` / `applyOpponentMove`.

Механіка 2 додає тип `'upgrade'` — це не зачіпає Firebase-шар взагалі.

```typescript
// mechanic2/index.ts
encodeMove(action: PlayerAction, side: Side): GameMove {
  if (action.type === 'upgrade') {
    const p = action.payload as { x: number; y: number }
    return { side, type: 'upgrade', payload: { ox: p.x, oy: p.y }, timestamp: Date.now() }
  }
  // ...
}
```

---

## LobbyScene: вибір механіки

`SceneGameData` у `types.ts` отримує одне нове поле:

```typescript
export interface SceneGameData {
  roomCode: string
  side: Side
  nickname?: string
  offline?: boolean
  mechanic: IGameMechanic<unknown, unknown>   // ← нове
}
```

У `LobbyScene` додається UI для вибору механіки (наприклад, два режими — "Класика" і "Фронт"). При переході в гру передається відповідний об'єкт:

```typescript
import { mechanic1 } from '../mechanics/mechanic1'
import { mechanic2 } from '../mechanics/mechanic2'

// При старті офлайн-гри:
void engine.goToScene('game', {
  sceneActivationData: { ..., mechanic: selectedMechanic }
})
```

---

## Розподіл відповідальностей

| Що | Де |
|----|----|
| Правила гри, симуляція | `mechanics/mechanicN/update.ts` |
| Відображення | `mechanics/mechanicN/render.ts` |
| Константи і розмір сітки | `mechanics/mechanicN/config.ts` |
| Типи стану | `mechanics/mechanicN/game-types.ts` |
| AI бот | `mechanics/mechanicN/bot.ts` |
| HTML-HUD (show/hide/update) | `mechanics/mechanicN/hud.ts` |
| Логіка drag/tap → PlayerAction | `mechanics/mechanicN/input.ts` |
| Публічний API механіки | `mechanics/mechanicN/index.ts` |
| Orchestration, Firebase, lifecycle | `scenes/GameScene.ts` |
| Маршрутизація між сценами | `scenes/LobbyScene.ts` |
| Загальний інтерфейс | `mechanics/types.ts` |

---

## Що НЕ змінюється

- `src/firebase/` — повністю без змін.
- `src/scenes/WaitingScene.ts`, `EndScene.ts` — без змін.
- `src/ui/` — без змін.
- `public/manifest.json`, `public/sw.js` — без змін.
- `src/main.ts` — без змін (Engine ініціалізується як зараз, розмір патчиться у GameScene).

---

## План міграції

Міграція відбувається у два незалежних кроки; Механіка 1 продовжує працювати після кожного.

### Крок 1 — Перенести Механіку 1 без змін логіки

1. Створити `src/mechanics/types.ts` з інтерфейсом `IGameMechanic`.
2. Перемістити `src/game/` → `src/mechanics/mechanic1/` (rename директорії).
3. Розбити `GameScene.ts`: виокремити HUD-маніпуляції в `mechanic1/hud.ts`, логіку drag/tap в `mechanic1/input.ts`.
4. Написати `mechanic1/index.ts` — об'єкт, що реалізує `IGameMechanic`.
5. Рефакторити `GameScene.ts` — замінити прямі імпорти на виклики через `this.mechanic`.
6. Оновити `SceneGameData` у `types.ts`, `LobbyScene.ts`.
7. Перевірити: Механіка 1 офлайн і онлайн працює як раніше.

### Крок 2 — Реалізувати Механіку 2

1. Створити `src/mechanics/mechanic2/` з нуля.
2. Реалізувати всі файли за зразком Механіки 1.
3. Написати `mechanic2/index.ts`.
4. Додати вибір механіки в `LobbyScene`.
5. Протестувати офлайн (vs бот).

Крок 2 не вимагає жодних змін у `GameScene`, Firebase або інших сценах.
