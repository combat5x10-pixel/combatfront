import { PROTOCOL_REVISION, type Side, type GameMove, type IMechanic, type PlayerAction } from '../../types'
import type { GameState } from './game-types'
import type { BotCtx } from './bot'
import { initGameState } from './init'
import { updateGameState } from './update'
import { applyRemoteMove } from './remote-move'
import { renderGameState } from './render'
import { createDefenseBotCtx, updateBot } from './bot'
import { showHud, hideHud, updateHud } from './hud'
import { createGameSnapshot, hydrateGameSnapshot } from './snapshot'
import { COMBAT_VIEW } from '../../../engine/viewport'
import {
  PANEL_H,
  TOP_BAR_H,
  worldToGrid,
  onDragMove,
  clearDrag,
  handleDrag,
  handleTap,
} from './input'
export const mechanic1: IMechanic<GameState, BotCtx> = {
  id: 'mechanic1',
  orientation: 'portrait',
  engineSize: { w: COMBAT_VIEW.width, h: COMBAT_VIEW.height },
  panelH:   PANEL_H,
  topBarH:  TOP_BAR_H,

  // ── Lifecycle ──────────────────────────────────────────────────────────────
  init:      (side: Side, context) => initGameState(side, context),
  update:    (state, dt, options)  => updateGameState(state, dt, options),
  render:    renderGameState,
  getWinner: (state) => state.winner,

  // ── Input ──────────────────────────────────────────────────────────────────
  worldToGrid,
  onDragMove:  (state, from, to) => onDragMove(state, from, to),
  clearDrag:   (state)           => clearDrag(state),
  handleDrag:  (state, from, to) => handleDrag(state, from, to),
  handleTap:   (state, cell)     => handleTap(state, cell),

  // ── Bot ────────────────────────────────────────────────────────────────────
  createBotCtx: (difficulty, restored) => createDefenseBotCtx(difficulty, restored),
  updateBot:    (state, bot) => updateBot(state, bot),

  // ── HUD ────────────────────────────────────────────────────────────────────
  showHud:   (side, isOffline, state) => showHud(side, isOffline, state),
  hideHud:   ()              => hideHud(),
  updateHud: (state, side)   => updateHud(state, side),

  // ── Firebase sync ──────────────────────────────────────────────────────────
  encodeMove(action: PlayerAction, side: Side, meta): GameMove {
    return {
      side,
      type:      action.type as GameMove['type'],
      payload:   action.payload as unknown as GameMove['payload'],
      sideSeq: meta?.sideSeq ?? 0,
      issuedTick: meta?.issuedTick ?? 0,
      protocolRevision: PROTOCOL_REVISION,
      timestamp: Date.now(),
    }
  },

  applyOpponentMove: (state: GameState, move: GameMove): boolean => applyRemoteMove(state, move),

  createSnapshot: state => createGameSnapshot(state),
  hydrateSnapshot: (state, snapshot, side) => hydrateGameSnapshot(state, snapshot, side),
}
