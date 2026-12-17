import { t as translateText } from '../../../i18n'
import { experimental, knownForce, concealedSmallGroup, fieldForces, fieldTraversal,withFieldObservation } from './terrain-experiment'
import { GRID } from './config'
import { getMapDefinition } from '../../maps/catalog'
import type { MapDefinition } from '../../maps/types'
import type { FieldForce } from './terrain-experiment'
import { getBaseDefenseRing, isInBaseFireZone } from './base-defense'
import type { GameState, Outpost, Column, Base, Side } from './game-types'
import { flipWorkshopView } from '../../maps/workshopOrientation'
import { getMapSurfaceRevision, drawMapSurface, drawMapGrid } from '../../maps/render'
import { getTraversalInfo } from '../../maps/terrain'
import { canSideObserveCell } from './update'
import { FIELD_WORKS_CONFIG, fieldRevision2, fieldWorksActive, fortificationStage, linksActive } from './fortification'
import { CONTACT_LIFETIME, staleReportAge } from './terrain-experiment'
import { TIER_VISUALS, troopsToTier, type UnitTier } from './unit-tier'

const REPLAY_VISIBLE_CELLS=new Set(Array.from({length:200},(_,i)=>`${i%10},${Math.floor(i/10)}`))

export function renderGameState(
  ctx:CanvasRenderingContext2D,state:GameState,w:number,h:number,options:{artillery?:boolean;revealAll?:boolean;columnPositions?:ReadonlyMap<string,{x:number;y:number}>}={}
):void{
  withFieldObservation(state,()=>renderField(ctx,state,w,h,options))
}
function renderField(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  w: number,
  h: number,
  options: { artillery?: boolean; revealAll?: boolean; columnPositions?:ReadonlyMap<string,{x:number;y:number}> } = {}
): void {
  if(options.revealAll&&experimental(state))state={...state,match:{...state.match,terrainRules:undefined}}
  const cw = w / GRID.cols
  const ch = h / GRID.rows
  const flip = flipWorkshopView(state.match.mapId,state.mySide)

  ctx.clearRect(0, 0, w, h)

  const visibleCells = options.revealAll ? REPLAY_VISIBLE_CELLS : calcVisibleCells(state, state.mySide)
  drawBackground(ctx, state, w, h, cw, ch, visibleCells, flip)
  if (state.fieldWorks) drawFortification(ctx, state, cw, ch, visibleCells, flip, !!options.revealAll)
  // Keep the command vector below every tactical marker so it never crosses
  // the troop count at its origin or destination.
  drawDragArrow(ctx, state, cw, ch, flip)
  drawCombatFlashes(ctx, state, cw, ch, visibleCells, flip)
  drawSelectedBaseDefense(ctx, state, cw, ch, flip)
  drawBases(ctx, state, cw, ch, visibleCells, flip)
  drawOutposts(ctx, state, cw, ch, visibleCells, flip)
  drawColumns(ctx, state, cw, ch, visibleCells, flip,options.columnPositions)
  if (state.fieldWorks && !options.revealAll) drawStaleReports(ctx, state, cw, ch, flip)
  if (state.fieldWorks?.orders.length && !options.revealAll) drawDelayedOrders(ctx, state, cw, ch, flip)
  // Artillery and moving shells are high-value live objects, so keep their
  // silhouettes above stationary markers when several objects share a cell.
  if (options.artillery !== false) drawArtillery(ctx, state, cw, ch, flip)
  drawProjectiles(ctx, state, cw, ch, visibleCells, flip)
  drawDamageNumbers(ctx, state, cw, ch, flip)
}
// ─── Coordinate helpers ───────────────────────────────────────────────────────

/** Display row index for a game-coordinate row */
function dr(row: number, flip: boolean): number {
  return flip ? GRID.rows - 1 - row : row
}

/** Top pixel Y of a grid row (for fillRect) */
function ty(row: number, ch: number, flip: boolean): number {
  return dr(row, flip) * ch
}

/** Center pixel Y of a grid row (for arc / text) — works for fractional rows too */
function cy(row: number, ch: number, flip: boolean): number {
  return (flip ? GRID.rows - 1 - row : row) * ch + ch / 2
}

const TEAM_PALETTES = {
  blue: { line: '#61b7ff', tile: 'rgba(18,73,119,0.58)', tileStrong: 'rgba(18,79,128,0.72)' },
  red: { line: '#ff6b67', tile: 'rgba(126,35,34,0.56)', tileStrong: 'rgba(137,38,37,0.72)' },
} as const

function teamPalette(side: Side) {
  return TEAM_PALETTES[side]
}

function drawBaseGlyph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1.2, size * 0.12)
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(x - size, y + size * 0.65)
  ctx.lineTo(x - size * 0.72, y - size * 0.45)
  ctx.lineTo(x + size * 0.72, y - size * 0.45)
  ctx.lineTo(x + size, y + size * 0.65)
  ctx.closePath()
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x - size * 0.35, y + size * 0.65)
  ctx.lineTo(x - size * 0.35, y)
  ctx.lineTo(x + size * 0.35, y)
  ctx.lineTo(x + size * 0.35, y + size * 0.65)
  ctx.stroke()
  ctx.restore()
}

function traceChamferedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  cut: number,
): void {
  const halfW = width / 2
  const halfH = height / 2
  ctx.beginPath()
  ctx.moveTo(x - halfW + cut, y - halfH)
  ctx.lineTo(x + halfW - cut, y - halfH)
  ctx.lineTo(x + halfW, y - halfH + cut)
  ctx.lineTo(x + halfW, y + halfH - cut)
  ctx.lineTo(x + halfW - cut, y + halfH)
  ctx.lineTo(x - halfW + cut, y + halfH)
  ctx.lineTo(x - halfW, y + halfH - cut)
  ctx.lineTo(x - halfW, y - halfH + cut)
  ctx.closePath()
}

function traceColumnTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  notch: number,
): void {
  const halfW = width / 2
  const halfH = height / 2
  ctx.beginPath()
  ctx.moveTo(x - halfW + notch, y - halfH)
  ctx.lineTo(x + halfW - notch, y - halfH)
  ctx.lineTo(x + halfW, y)
  ctx.lineTo(x + halfW - notch, y + halfH)
  ctx.lineTo(x - halfW + notch, y + halfH)
  ctx.lineTo(x - halfW, y)
  ctx.closePath()
}

// Troop labels repeat for many frames. Canvas text measurement can force font
// work on the main thread; keep the fitted font until the displayed count changes.
const fittedTacticalFonts = new Map<string, string>()
const MAX_FITTED_FONTS = 512

function setFittedTacticalFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxSize: number,
  minSize: number,
  maxWidth: number,
): void {
  const key = `${text}:${maxSize}:${minSize}:${maxWidth}`
  const cached = fittedTacticalFonts.get(key)
  if (cached) {
    ctx.font = cached
    return
  }
  const family = '"Arial Narrow", "Roboto Mono", monospace'
  ctx.font = `800 ${maxSize}px ${family}`
  const measuredWidth = ctx.measureText(text).width
  const fittedSize = measuredWidth > maxWidth
    ? Math.max(minSize, maxSize * maxWidth / measuredWidth)
    : maxSize
  const font = `800 ${fittedSize}px ${family}`
  if (fittedTacticalFonts.size >= MAX_FITTED_FONTS) {
    fittedTacticalFonts.delete(fittedTacticalFonts.keys().next().value!)
  }
  fittedTacticalFonts.set(key, font)
  ctx.font = font
}

export function drawTacticalOutpostMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  level: UnitTier,
  troops: number,
  lineColor: string,
  tileColor: string,
  ready: boolean,
  buildProgress: number,
): void {
  const visual = TIER_VISUALS[level]
  const width = visual.width
  const height = visual.height
  const halfW = width / 2
  const halfH = height / 2
  const cut = Math.max(4, Math.min(width, height) * 0.16)

  ctx.save()

  // Dense dark core and luminous faction layer keep the marker readable on
  // both bright fields and forest while resembling a command-post data tag.
  traceChamferedRect(ctx, x, y, width, height, cut)
  ctx.fillStyle = 'rgba(4,10,16,0.88)'
  ctx.fill()
  traceChamferedRect(ctx, x, y, width, height, cut)
  ctx.globalAlpha = 0.72
  ctx.fillStyle = tileColor
  ctx.shadowBlur = 0
  ctx.shadowColor = lineColor
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.shadowBlur = 0

  traceChamferedRect(ctx, x, y, width, height, cut)
  ctx.strokeStyle = lineColor
  ctx.lineWidth = 2
  ctx.stroke()

  if (level >= 2) {
    traceChamferedRect(ctx, x, y, width - 6, height - 6, Math.max(2, cut - 2))
    ctx.globalAlpha = 0.42
    ctx.strokeStyle = '#e7f4ff'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  if (level >= 3) {
    ctx.strokeStyle = lineColor
    ctx.globalAlpha = 0.62
    ctx.lineWidth = 1.25
    ctx.beginPath()
    ctx.moveTo(x, y - halfH + 5)
    ctx.lineTo(x, y + halfH - 5)
    ctx.moveTo(x - halfW - 3, y - height * 0.22)
    ctx.lineTo(x - halfW - 3, y + height * 0.22)
    ctx.moveTo(x + halfW + 3, y - height * 0.22)
    ctx.lineTo(x + halfW + 3, y + height * 0.22)
    ctx.stroke()
    ctx.globalAlpha = 1
  }

  // Corner acquisition brackets.
  const bracket = Math.max(4, Math.min(width, height) * 0.13)
  const outerX = halfW + 2
  const outerY = halfH + 2
  ctx.strokeStyle = '#e7f4ff'
  ctx.globalAlpha = level === 1 ? 0.45 : 0.78
  ctx.lineWidth = 1.35
  ctx.beginPath()
  ctx.moveTo(x - outerX, y - outerY + bracket)
  ctx.lineTo(x - outerX, y - outerY)
  ctx.lineTo(x - outerX + bracket, y - outerY)
  ctx.moveTo(x + outerX - bracket, y - outerY)
  ctx.lineTo(x + outerX, y - outerY)
  ctx.lineTo(x + outerX, y - outerY + bracket)
  ctx.moveTo(x + outerX, y + outerY - bracket)
  ctx.lineTo(x + outerX, y + outerY)
  ctx.lineTo(x + outerX - bracket, y + outerY)
  ctx.moveTo(x - outerX + bracket, y + outerY)
  ctx.lineTo(x - outerX, y + outerY)
  ctx.lineTo(x - outerX, y + outerY - bracket)
  ctx.stroke()
  ctx.globalAlpha = 1

  // Level pips at the top replace a tiny structure illustration.
  const pipGap = 4
  const pipW = 3
  const pipsW = level * pipW + (level - 1) * pipGap
  ctx.fillStyle = lineColor
  for (let i = 0; i < level; i++) {
    ctx.fillRect(x - pipsW / 2 + i * (pipW + pipGap), y - halfH + 4, pipW, 2)
  }

  if (level === 4) {
    ctx.fillStyle = '#e7f4ff'
    for (const [nodeX, nodeY] of [
      [x - halfW + 5, y - halfH + 5],
      [x + halfW - 5, y - halfH + 5],
      [x + halfW - 5, y + halfH - 5],
      [x - halfW + 5, y + halfH - 5],
    ]) {
      ctx.beginPath()
      ctx.arc(nodeX, nodeY, 1.7, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const label = Math.floor(troops).toString()
  setFittedTacticalFont(ctx, label, visual.fontSize, 15, width - 10)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = 'rgba(0,0,0,0.92)'
  ctx.lineWidth = 4
  ctx.strokeText(label, x, y + 2)
  ctx.fillStyle = '#ffffff'
  ctx.fillText(label, x, y + 2)

  if (!ready) {
    const progress = Math.max(0, Math.min(1, buildProgress))
    const barX = x - halfW + 4
    const barY = y + halfH - 5
    const barW = width - 8
    ctx.fillStyle = 'rgba(0,0,0,0.72)'
    ctx.fillRect(barX, barY, barW, 3)
    ctx.fillStyle = '#ffd35a'
    ctx.shadowBlur = 0
    ctx.shadowColor = '#ffb000'
    ctx.fillRect(barX, barY, barW * progress, 3)
  }

  ctx.restore()
}

function drawColumnGlyph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save()
  ctx.fillStyle = color
  for (const offset of [-0.72, 0, 0.72]) {
    const px = x + offset * size
    ctx.beginPath()
    ctx.moveTo(px, y - size * 0.48)
    ctx.lineTo(px + size * 0.3, y)
    ctx.lineTo(px, y + size * 0.48)
    ctx.lineTo(px - size * 0.3, y)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

function drawArtilleryGlyph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = Math.max(1.5, size * 0.1)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(x, y, size * 0.72, 0, Math.PI * 2)
  ctx.moveTo(x - size, y)
  ctx.lineTo(x + size, y)
  ctx.moveTo(x, y - size)
  ctx.lineTo(x, y + size)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x, y, size * 0.16, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// ─── Fog cell sets ────────────────────────────────────────────────────────────

// ─── Visible cells ────────────────────────────────────────────────────────────

interface VisibilityCacheEntry {
  signature: string
  cells: Set<string>
  map: MapDefinition
  observers: Map<string, { signature: string; cells: Set<string> }>
}

const visibilityCache = new WeakMap<GameState, Partial<Record<Side, VisibilityCacheEntry>>>()

export function calcVisibleCells(state: GameState, side: Side = state.mySide): Set<string> {
  // Only friendly observers and hostile outposts revealing themselves by direct
  // fire affect this side's vision. Enemy movement must not invalidate it.
  // Preserve exact coordinates and every life/readiness/range dependency so
  // same-tick commands and hydrated checkpoints still refresh immediately.
  let signature = state.match.mapId + ':' + state.match.terrainRules + ':'
  const bases = side === 'blue' ? state.blueBases : state.redBases
  for (const base of bases) signature += `b${base.x},${base.y},${base.troops > 0};`
  for (const op of state.outposts) {
    signature += `o${op.side},${op.x},${op.y},${op.troops > 0},${op.range},${op.ready},${experimental(state)&&concealedSmallGroup(state,op)};`
  }
  for (const column of state.columns) {
    if (column.side !== side) continue
    signature += `c${column.x},${column.y},${column.troops > 0},${column.arrived};`
  }
  // Field links: the lit area follows the command network, not every unit.
  const links = linksActive(state)
  if (links) for (const force of [...state.outposts, ...state.columns]) if (force.side === side) signature += `l${force.id},${force.connected};`
  const art = side === 'blue' ? state.blueArt : state.redArt
  signature += `a${art.x},${art.y},${art.hp > 0}`
  let cached = visibilityCache.get(state)
  if (!cached) {
    cached = {}
    visibilityCache.set(state, cached)
  }
  const previous = cached[side]
  const map = getMapDefinition(state.match.mapId)
  if (previous?.signature === signature && previous.map === map) return previous.cells
  const visible = new Set<string>()
  const observers: VisibilityCacheEntry['observers'] = new Map()
  // Keep each stationary observer's exact footprint when another unit moves.
  // Use the canonical rule on a one-observer view, so terrain, diagonal vision,
  // readiness and historical rule versions do not acquire a second definition.
  const empty = { ...state, blueBases: [], redBases: [], outposts: [], columns: [],
    blueArt: { ...state.blueArt, hp: 0 }, redArt: { ...state.redArt, hp: 0 } } as GameState
  const addObserver = (force: FieldForce, kind: 'base' | 'outpost' | 'column' | 'art') => {
    const key = `${kind}:${force.id}`
    const ownSignature = `${state.match.terrainRules}:${force.x}:${force.y}:${'range' in force ? force.range : ''}:${'ready' in force ? force.ready : ''}`
    let entry = previous?.map === map ? previous.observers.get(key) : undefined
    if (!entry || entry.signature !== ownSignature) {
      const view = { ...empty }
      if (kind === 'base') { if (side === 'blue') view.blueBases = [force as Base]; else view.redBases = [force as Base] }
      else if (kind === 'outpost') view.outposts = [force as Outpost]
      else if (kind === 'column') view.columns = [force as Column]
      else if (side === 'blue') view.blueArt = force as GameState['blueArt']
      else view.redArt = force as GameState['redArt']
      const cells = new Set<string>()
      for (let row = 0; row < GRID.rows; row++) for (let col = 0; col < GRID.cols; col++) {
        if (canSideObserveCell(view, side, col, row)) cells.add(`${col},${row}`)
      }
      entry = { signature: ownSignature, cells }
    }
    observers.set(key, entry)
    for (const key of entry.cells) visible.add(key)
  }
  for (const base of bases) if (base.troops > 0) addObserver(base, 'base')
  for (const op of state.outposts) if (op.side === side && op.troops > 0 && (!links || op.connected)) addObserver(op, 'outpost')
  for (const column of state.columns) if (column.side === side && column.troops > 0 && !column.arrived && (!links || column.connected)) addObserver(column, 'column')
  if (art.hp > 0) addObserver(art, 'art')
  // Hostile firing positions may expose themselves beyond normal own vision.
  for (const enemy of state.outposts) {
    if (enemy.side === side || !enemy.ready || enemy.troops <= 0) continue
    const key = `${enemy.x},${enemy.y}`
    if (!visible.has(key) && Number.isInteger(enemy.x) && Number.isInteger(enemy.y)
      && canSideObserveCell(state, side, enemy.x, enemy.y)) visible.add(key)
  }
  cached[side] = { signature, cells: visible, observers, map }
  return visible
}

// ─── Background ───────────────────────────────────────────────────────────────

interface BackgroundLayer {
  terrainKey: string
  visibilityKey: string
  visibleCells: Set<string>
  terrain: HTMLCanvasElement
  canvas: HTMLCanvasElement
}

// A brigade keeps all nine game states alive. A WeakMap therefore retained two
// full raster surfaces per visited district until the entire battle ended.
// Restored replay frames and network checkpoints replace GameState objects.
// The raster belongs to a map/viewport, so its lifetime must not follow frames.
const backgroundLayers = new Map<string, BackgroundLayer>()
const MAX_BACKGROUND_LAYERS = 3
function releaseLayer(layer: BackgroundLayer): void {
  layer.terrain.width = layer.terrain.height = 0
  layer.canvas.width = layer.canvas.height = 0
}
export function releaseBattlefieldLayers(): void {
  for (const layer of backgroundLayers.values()) releaseLayer(layer)
  backgroundLayers.clear()
}

function drawBackground(ctx: CanvasRenderingContext2D, state: GameState, w: number, h: number,
  cw: number, ch: number, visibleCells: Set<string>, flip: boolean): void {
  const surfaceRevision=getMapSurfaceRevision(state.match.mapId)
  const scale = Math.min(state.match.mapId.startsWith('brigade-')?3:1.5, Math.max(1, Math.abs(ctx.getTransform().a)))
  const terrainKey = `${state.match.mapId}:${w}:${h}:${scale}:${flip}:${surfaceRevision}`
  let layer = backgroundLayers.get(terrainKey)
  const terrainChanged = !layer || layer.terrainKey !== terrainKey
  if (!layer) {
    layer = {
      terrainKey: '', visibilityKey: '', visibleCells,
      terrain: document.createElement('canvas'), canvas: document.createElement('canvas'),
    }
    backgroundLayers.set(terrainKey, layer)
    if (backgroundLayers.size > MAX_BACKGROUND_LAYERS) {
      const oldest = backgroundLayers.keys().next().value!
      releaseLayer(backgroundLayers.get(oldest)!)
      backgroundLayers.delete(oldest)
    }
  } else {
    backgroundLayers.delete(terrainKey)
    backgroundLayers.set(terrainKey, layer)
  }
  if (terrainChanged) {
    layer.terrainKey = terrainKey
    const width = Math.ceil(w * scale)
    const height = Math.ceil(h * scale)
    for (const canvas of [layer.terrain, layer.canvas]) {
      // Resetting even an unchanged canvas size reallocates its backing store.
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
    }
    const paint = layer.terrain.getContext('2d')!
    paint.setTransform(scale, 0, 0, scale, 0, 0)
    paint.clearRect(0, 0, w, h)
    drawMapSurface(paint, state.match.mapId, w, h, flip)
  }
  if (terrainChanged || layer.visibleCells !== visibleCells) {
    const visibilityKey = [...visibleCells].join(';')
    if (terrainChanged || layer.visibilityKey !== visibilityKey) {
      const paint = layer.canvas.getContext('2d')!
      paint.setTransform(scale, 0, 0, scale, 0, 0)
      paint.clearRect(0, 0, w, h)
      // The full terrain photo is scaled only after a map/viewport change.
      // Vision changes composite cheap cell tints over that retained bitmap.
      paint.drawImage(layer.terrain, 0, 0, w, h)
      drawBackgroundOverlay(paint, w, h, cw, ch, visibleCells, flip)
      layer.visibilityKey = visibilityKey
    }
    layer.visibleCells = visibleCells
  }
  ctx.drawImage(layer.canvas, 0, 0, w, h)
}

function drawBackgroundOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cw: number,
  ch: number,
  visibleCells: Set<string>,
  flip: boolean,
): void {
  for (let row = 0; row < GRID.rows; row++) {
    for (let col = 0; col < GRID.cols; col++) {
      ctx.fillStyle = visibleCells.has(`${col},${row}`)
        ? ((col + row) % 2 === 0 ? 'rgba(15,24,14,0.08)' : 'rgba(35,29,18,0.11)')
        : 'rgba(7,9,10,0.22)'
      ctx.fillRect(col * cw, ty(row, ch, flip), cw, ch)
    }
  }

  drawMapGrid(ctx, w, h, flip)
}

function drawSelectedBaseDefense(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  flip: boolean,
): void {
  if (!state.selectedBaseId) return
  const selected = [...state.blueBases, ...state.redBases]
    .find(base => base.id === state.selectedBaseId && base.troops > 0)
  if (!selected) return
  const bases = selected.side === 'blue' ? state.blueBases : state.redBases
  const baseCells = new Set(bases.map(base => `${base.x},${base.y}`))
  const colors: Record<1 | 2 | 3, string> = {
    1: 'rgba(255,82,72,0.58)',
    2: 'rgba(255,183,68,0.42)',
    3: 'rgba(255,219,116,0.28)',
  }

  ctx.save()
  for (let row = 0; row < GRID.rows; row++) {
    for (let col = 0; col < GRID.cols; col++) {
      if (baseCells.has(`${col},${row}`)) continue
      const ring = bases.reduce<0 | 1 | 2 | 3>((best, base) => {
        const next = getBaseDefenseRing(col, row, base.x, base.y)
        if (next === 0) return best
        return best === 0 || next < best ? next : best
      }, 0)
      if (ring === 0) continue
      ctx.strokeStyle = colors[ring]
      ctx.lineWidth = ring === 1 ? 1.8 : 1
      ctx.strokeRect(col * cw + 2, ty(row, ch, flip) + 2, cw - 4, ch - 4)
    }
  }
  ctx.restore()
}

// ─── Projectiles ──────────────────────────────────────────────────────────────

function drawProjectiles(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  visibleCells: Set<string>,
  flip: boolean
): void {
  for (const proj of state.projectiles) {
    const ownProjectile = proj.side === state.mySide
    const projectileVisible = visibleCells.has(`${Math.round(proj.x)},${Math.round(proj.y)}`)
    if (!ownProjectile && !projectileVisible) continue
    const px = proj.x * cw + cw / 2
    const py = cy(proj.y, ch, flip)
    const color = proj.side === 'blue' ? '#4af' : '#f44'

    // Trail — compute direction in pixel space using flipped target coords
    const tpx = proj.tx * cw + cw / 2
    const tpy = cy(proj.ty, ch, flip)
    const dpx = tpx - px
    const dpy = tpy - py
    const dist = Math.sqrt(dpx * dpx + dpy * dpy)
    if (dist > 0) {
      ctx.strokeStyle = color
      ctx.globalAlpha = 0.45
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(px - (dpx / dist) * cw * 0.6, py - (dpy / dist) * ch * 0.6)
      ctx.lineTo(px, py)
      ctx.stroke()
      ctx.globalAlpha = 1
    }

    // Shell
    ctx.fillStyle = color
    ctx.shadowBlur = 0
    ctx.shadowColor = color
    ctx.beginPath()
    ctx.arc(px, py, cw * 0.18, 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(px, py, cw * 0.08, 0, Math.PI * 2)
    ctx.fill()
  }
}

// ─── Artillery ────────────────────────────────────────────────────────────────

function drawArtillery(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  flip: boolean
): void {
  for (const art of [state.blueArt, state.redArt]) {
    const isMine = art.side === state.mySide
    if (!isMine && !art.visible) continue

    const ax = art.x * cw + cw / 2
    const ay = cy(art.y, ch, flip)
    const color = art.side === 'blue' ? '#4af' : '#f44'
    const r = Math.min(cw, ch) * 0.42

    const reload = art.side === 'blue' ? state.blueArtReload : state.redArtReload
    const isReloading = isMine && reload > 0
    const isRedeploying = isMine && art.redeployTimer > 0
    const hpFraction = Math.max(0, Math.min(1, art.hp / 9))

    // Dark background circle
    ctx.fillStyle = '#1a1a1a'
    ctx.beginPath()
    ctx.arc(ax, ay, r, 0, Math.PI * 2)
    ctx.fill()

    // HP fill — clip to circle, fill from bottom up
    ctx.save()
    ctx.beginPath()
    ctx.arc(ax, ay, r, 0, Math.PI * 2)
    ctx.clip()
    ctx.fillStyle = art.suppressed ? '#d8831f' : isReloading || isRedeploying ? '#555' : color
    ctx.globalAlpha = isReloading || isRedeploying ? 0.6 : 1
    const fillH = 2 * r * hpFraction
    ctx.fillRect(ax - r, ay + r - fillH, 2 * r, fillH)
    ctx.globalAlpha = 1
    ctx.restore()

    // Outline
    ctx.shadowBlur = 0
    ctx.shadowColor = art.suppressed ? '#ff9f1c' : color
    ctx.strokeStyle = isReloading || isRedeploying ? '#777' : art.suppressed ? '#ffd35a' : '#fff'
    ctx.lineWidth = isMine ? 3 : 2
    ctx.beginPath()
    ctx.arc(ax, ay, r, 0, Math.PI * 2)
    ctx.stroke()
    ctx.shadowBlur = 0

    // Icon / timer
    if (art.hp <= 0) {
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.moveTo(ax - r * 0.42, ay - r * 0.42)
      ctx.lineTo(ax + r * 0.42, ay + r * 0.42)
      ctx.moveTo(ax + r * 0.42, ay - r * 0.42)
      ctx.lineTo(ax - r * 0.42, ay + r * 0.42)
      ctx.stroke()
    } else if (art.suppressed) {
      drawArtilleryGlyph(ctx, ax, ay, r * 1.05, '#fff')
      ctx.strokeStyle = '#ffd35a'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.arc(ax, ay, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - hpFraction))
      ctx.stroke()
      ctx.font = 'bold 8px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillStyle = '#ffd35a'
      ctx.fillText(translateText('ЗАХОП.'), ax, ay + r + 5)
    } else if (isReloading || isRedeploying) {
      ctx.font = `bold ${cw * 0.42}px monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#aaa'
      ctx.fillText(`${Math.ceil(isRedeploying ? art.redeployTimer : reload)}`, ax, ay)
    } else {
      drawArtilleryGlyph(ctx, ax, ay, r * 1.15, '#fff')
    }
  }
}

// ─── Bases ────────────────────────────────────────────────────────────────────

function drawBases(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  visibleCells: Set<string>,
  flip: boolean
): void {
  for (const base of [...state.blueBases, ...state.redBases]) {
    const isEnemy = base.side !== state.mySide
    const cellVisible = visibleCells.has(`${base.x},${base.y}`)

    const bx = base.x * cw
    const by = ty(base.y, ch, flip)
    const palette = teamPalette(base.side)
    const underAttack = isBaseUnderAttack(base, state)

    ctx.fillStyle = palette.tile
    ctx.fillRect(bx, by, cw, ch)

    ctx.strokeStyle = underAttack ? '#ffd35a' : palette.line
    ctx.lineWidth = underAttack ? 3 : 2
    ctx.shadowBlur = 0
    ctx.shadowColor = underAttack ? '#ff9f1c' : palette.line
    ctx.strokeRect(bx, by, cw, ch)
    ctx.shadowBlur = 0

    {
      ctx.font = `bold ${cw * 0.34}px monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#fff'
      ctx.fillText(isEnemy && !cellVisible ? '?' : Math.floor(base.troops).toString(), bx + cw / 2, by + ch * 0.37)
      drawBaseGlyph(ctx, bx + cw / 2, by + ch * 0.72, Math.min(cw, ch) * 0.2, '#dcecff')
    }
  }
}

// ─── Outposts ─────────────────────────────────────────────────────────────────

function drawOutposts(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  visibleCells: Set<string>,
  flip: boolean
): void {
  for (const op of state.outposts) {
    if (!isOutpostVisible(op, state, visibleCells)) continue

    const ox = op.x * cw + cw / 2
    const oy = cy(op.y, ch, flip)
    const palette = teamPalette(op.side)
    const level = troopsToTier(op.troops)
    const progress = op.ready || op.buildDuration <= 0
      ? 1
      : 1 - op.buildTimer / op.buildDuration

    drawTacticalOutpostMarker(
      ctx,
      ox,
      oy,
      level,
      op.troops,
      palette.line,
      palette.tileStrong,
      op.ready,
      progress,
    )

    if (op.side === state.mySide && op.ready && !op.connected) {
      ctx.save()
      ctx.fillStyle = '#ffca55'
      ctx.strokeStyle = 'rgba(0,0,0,0.9)'
      ctx.lineWidth = 3
      ctx.font = 'bold 15px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.strokeText('⌁', ox + 18, oy - 18)
      ctx.fillText('⌁', ox + 18, oy - 18)
      ctx.restore()
    }
  }
}

// ─── Columns ──────────────────────────────────────────────────────────────────

function drawColumns(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  visibleCells: Set<string>,
  flip: boolean,
  positions?:ReadonlyMap<string,{x:number;y:number}>
): void {
  for (const col of state.columns) {
    if (!isColumnVisible(col, state, visibleCells) || col.troops <= 0) continue

    // Visibility, threat and combat read the authoritative column above/below.
    // Only the friendly marker's painted coordinates may be interpolated.
    const display=col.side===state.mySide?positions?.get(col.id):undefined
    const colX = (display?.x??col.x) * cw + cw / 2
    const colY = cy(display?.y??col.y, ch, flip)
    const palette = teamPalette(col.side)
    const tier = troopsToTier(col.troops)
    const tierVisual = TIER_VISUALS[tier]
    const markerW = tierVisual.width
    const markerH = Math.max(28, tierVisual.height * 0.78)

    let underFire = col.engagement !== null
    if (!underFire) {
      for (const op of state.outposts) {
        if (op.side === col.side || !op.ready || (experimental(state)&&(!knownForce(state,col.side,op)||concealedSmallGroup(state,col)))) continue
        if ((op.x - col.x) ** 2 + (op.y - col.y) ** 2 <= op.range ** 2) {
          underFire = true
          break
        }
      }
    }
    if (!underFire) {
      const enemyBases = col.side === 'blue' ? state.redBases : state.blueBases
      underFire = enemyBases.some(base => (
        base.troops > 0
        && (!experimental(state)||!concealedSmallGroup(state,col))
        && isInBaseFireZone(col.x, col.y, base.x, base.y)
      ))
    }
    ctx.save()
    if (underFire) ctx.globalAlpha = Math.abs(Math.sin(state.time * 8)) * 0.3 + 0.7

    const notch = Math.max(5, markerW * 0.14)
    traceColumnTag(ctx, colX, colY, markerW, markerH, notch)
    ctx.fillStyle = 'rgba(4,10,16,0.86)'
    ctx.fill()
    traceColumnTag(ctx, colX, colY, markerW, markerH, notch)
    ctx.globalAlpha *= 0.76
    ctx.fillStyle = palette.tileStrong
    ctx.shadowBlur = 0
    ctx.shadowColor = underFire ? '#ffd35a' : palette.line
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.globalAlpha = underFire ? Math.abs(Math.sin(state.time * 8)) * 0.3 + 0.7 : 1

    traceColumnTag(ctx, colX, colY, markerW, markerH, notch)
    ctx.strokeStyle = underFire ? '#ffd35a' : palette.line
    ctx.lineWidth = underFire ? 2.5 : 1.5
    ctx.stroke()

    if (tier >= 2) {
      traceColumnTag(ctx, colX, colY, markerW - 6, markerH - 6, Math.max(3, notch - 2))
      ctx.globalAlpha = 0.45
      ctx.strokeStyle = '#e7f4ff'
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.globalAlpha = underFire ? Math.abs(Math.sin(state.time * 8)) * 0.3 + 0.7 : 1
    }
    if (tier >= 3) {
      ctx.strokeStyle = palette.line
      ctx.globalAlpha *= 0.65
      ctx.beginPath()
      ctx.moveTo(colX, colY - markerH / 2 + 5)
      ctx.lineTo(colX, colY + markerH / 2 - 5)
      ctx.stroke()
    }

    const pipWidth = 3
    const pipGap = 3
    const totalPipWidth = tier * pipWidth + (tier - 1) * pipGap
    ctx.globalAlpha = 1
    ctx.fillStyle = palette.line
    for (let index = 0; index < tier; index++) {
      ctx.fillRect(
        colX - totalPipWidth / 2 + index * (pipWidth + pipGap),
        colY - markerH / 2 + 4,
        pipWidth,
        2,
      )
    }
    if (tier === 4) {
      ctx.fillStyle = '#e7f4ff'
      for (const [x, y] of [
        [colX - markerW / 2 + 5, colY - markerH / 2 + 5],
        [colX + markerW / 2 - 5, colY - markerH / 2 + 5],
        [colX + markerW / 2 - 5, colY + markerH / 2 - 5],
        [colX - markerW / 2 + 5, colY + markerH / 2 - 5],
      ]) {
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3)
      }
    }

    const label = Math.floor(col.troops).toString()
    ctx.globalAlpha = 1
    setFittedTacticalFont(ctx, label, tierVisual.fontSize, 15, markerW - 10)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.strokeStyle = 'rgba(0,0,0,0.9)'
    ctx.lineWidth = 4
    ctx.strokeText(label, colX, colY - markerH * 0.14)
    ctx.fillStyle = '#fff'
    ctx.fillText(label, colX, colY - markerH * 0.14)
    drawColumnGlyph(ctx, colX, colY + markerH * 0.29, markerH * 0.17, '#dcecff')
    // Field links revision 2: an own column out of the command network carries
    // the same mark as an unlinked post, so the player sees whose reports stop.
    if (col.side === state.mySide && !col.connected && fieldRevision2(state) && linksActive(state)) {
      ctx.fillStyle = '#ffca55'
      ctx.strokeStyle = 'rgba(0,0,0,0.9)'
      ctx.lineWidth = 3
      ctx.font = 'bold 15px sans-serif'
      ctx.strokeText('⌁', colX + markerW / 2 + 4, colY - markerH / 2 - 2)
      ctx.fillText('⌁', colX + markerW / 2 + 4, colY - markerH / 2 - 2)
    }

    ctx.restore()
  }
}

// ─── Drag arrow ───────────────────────────────────────────────────────────────

function drawDragArrow(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  flip: boolean
): void {
  if (!state.dragFrom || !state.dragTo) return
  const myArt = state.mySide === 'blue' ? state.blueArt : state.redArt
  const myBases = state.mySide === 'blue' ? state.blueBases : state.redBases
  const startsOnGroundUnit = myBases.some(base => (
    base.x === state.dragFrom?.col && base.y === state.dragFrom?.row
  )) || state.outposts.some(outpost => (
    outpost.side === state.mySide
    && outpost.x === state.dragFrom?.col
    && outpost.y === state.dragFrom?.row
    && outpost.troops > 0
  ))
  const isArtilleryVector = (
    Math.round(myArt.x) === state.dragFrom.col
    && Math.round(myArt.y) === state.dragFrom.row
    && !startsOnGroundUnit
  )
  const path = state.dragPath ?? [state.dragFrom, state.dragTo]
  const drawablePath = state.dragPathBlocked ? [state.dragFrom, state.dragTo] : path

  ctx.lineWidth = 3
  ctx.setLineDash(state.dragPathBlocked || isArtilleryVector ? [8, 5] : [])
  for (let index = 1; index < drawablePath.length; index++) {
    const from = drawablePath[index - 1]
    const to = drawablePath[index]
    let color = 'rgba(255,255,255,0.64)'
    if (state.dragPathBlocked) {
      color = 'rgba(255,74,70,0.88)'
    } else if (!isArtilleryVector) {
      const source=state.dragFrom&&[...state.blueBases,...state.redBases,...state.outposts].find(f=>f.side===state.mySide&&f.x===state.dragFrom!.col&&f.y===state.dragFrom!.row)
      const traversal = experimental(state)?fieldTraversal(state.match.mapId,from,to,Math.floor((source?.troops??20)*state.troopPercent/100)):getTraversalInfo(state.match.mapId, from, to)
      color = !traversal.passable
        ? 'rgba(255,74,70,0.88)'
        : traversal.speedMultiplier >= 1
          ? 'rgba(94,255,145,0.78)'
          : traversal.speedMultiplier >= 0.65
            ? 'rgba(255,211,90,0.82)'
            : 'rgba(255,132,54,0.88)'
    }
    ctx.strokeStyle = color
    ctx.beginPath()
    ctx.moveTo(from.col * cw + cw / 2, cy(from.row, ch, flip))
    ctx.lineTo(to.col * cw + cw / 2, cy(to.row, ch, flip))
    ctx.stroke()
  }
  ctx.setLineDash([])

  const previous = drawablePath[Math.max(0, drawablePath.length - 2)]
  const target = drawablePath[drawablePath.length - 1]
  const previousX = previous.col * cw + cw / 2
  const previousY = cy(previous.row, ch, flip)
  const targetX = target.col * cw + cw / 2
  const targetY = cy(target.row, ch, flip)
  const angle = Math.atan2(targetY - previousY, targetX - previousX)
  ctx.fillStyle = state.dragPathBlocked ? 'rgba(255,74,70,0.88)' : 'rgba(255,255,255,0.68)'
  ctx.beginPath()
  ctx.moveTo(targetX, targetY)
  ctx.lineTo(targetX - 14 * Math.cos(angle - 0.4), targetY - 14 * Math.sin(angle - 0.4))
  ctx.lineTo(targetX - 14 * Math.cos(angle + 0.4), targetY - 14 * Math.sin(angle + 0.4))
  ctx.closePath()
  ctx.fill()
}

// ─── Combat flashes ───────────────────────────────────────────────────────────

function drawCombatFlashes(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  visibleCells: Set<string>,
  flip: boolean
): void {
  for (const f of state.combatFlashes) {
    if(experimental(state)&&[[f.fromX,f.fromY],[f.toX,f.toY]].some(([x,y])=>fieldForces(state).some(o=>Math.round(o.x)===Math.round(x)&&Math.round(o.y)===Math.round(y)&&o.side!==state.mySide&&!knownForce(state,state.mySide,o))))continue
    if (
      !visibleCells.has(`${Math.round(f.fromX)},${Math.round(f.fromY)}`)
      || !visibleCells.has(`${Math.round(f.toX)},${Math.round(f.toY)}`)
    ) continue
    const alpha = Math.max(0, f.alpha)
    ctx.globalAlpha = alpha
    ctx.strokeStyle = '#ffe066'
    ctx.lineWidth = 1.5
    ctx.shadowBlur = 0
    ctx.shadowColor = '#ffe066'
    ctx.beginPath()
    ctx.moveTo(f.fromX * cw + cw / 2, cy(f.fromY, ch, flip))
    ctx.lineTo(f.toX   * cw + cw / 2, cy(f.toY,   ch, flip))
    ctx.stroke()
    ctx.shadowBlur = 0
  }
  ctx.globalAlpha = 1
}

// ─── Damage numbers ───────────────────────────────────────────────────────────

function drawDamageNumbers(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cw: number,
  ch: number,
  flip: boolean
): void {
  ctx.save()
  ctx.font = `bold ${cw * 0.34}px monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const dn of state.damageNumbers) {
    if (!dn.visibleTo.includes(state.mySide)) continue
    ctx.globalAlpha = Math.max(0, dn.alpha)
    const x = dn.x * cw + cw * 0.70
    const y = cy(dn.y, ch, flip) - ch * 0.30
    const label = `-${dn.value}`
    ctx.strokeStyle = 'rgba(0,0,0,0.9)'
    ctx.lineWidth = 3
    ctx.strokeText(label, x, y)
    ctx.fillStyle = '#ff4'
    ctx.fillText(label, x, y)
  }
  ctx.restore()
}

// ─── Visibility helpers ───────────────────────────────────────────────────────

function isBaseUnderAttack(base: Base, state: GameState): boolean {
  if (base.troops <= 0) return false

  const hostileColumn = state.columns.some(
    col =>
      col.side !== base.side
      && (!experimental(state)||knownForce(state,base.side,col))
      && col.troops > 0
      && isInBaseFireZone(col.x, col.y, base.x, base.y),
  )
  if (hostileColumn) return true
  return state.outposts.some(
    op =>
      op.side !== base.side
      && (!experimental(state)||knownForce(state,base.side,op))
      && op.troops > 0
      && isInBaseFireZone(op.x, op.y, base.x, base.y),
  )
}

function isOutpostVisible(op: Outpost, state: GameState, visibleCells: Set<string>): boolean {
  if (op.side === state.mySide) return true
  if(experimental(state))return knownForce(state,state.mySide,op)
  return visibleCells.has(`${Math.round(op.x)},${Math.round(op.y)}`)
}

function isColumnVisible(col: Column, state: GameState, visibleCells: Set<string>): boolean {
  if (col.side === state.mySide) return true
  if(experimental(state))return knownForce(state,state.mySide,col)
  return visibleCells.has(`${Math.round(col.x)},${Math.round(col.y)}`)
}

// ─── Field works (fieldRules) ────────────────────────────────────────────────

/** Fortification marks: trench strokes along the lower edge of the cell, one
 * per stage (a faint stroke while still below stage 1), and a dotted 3×3 frame
 * around an own EW post. No text. Enemy works are drawn only where the enemy
 * post standing on them is itself visible to this player. */
function drawFortification(ctx: CanvasRenderingContext2D, state: GameState, cw: number, ch: number,
  visibleCells: Set<string>, flip: boolean, revealAll: boolean): void {
  if (!fieldWorksActive(state)) return
  const cells = state.fieldWorks!.cells
  if (!cells.length) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const cell of cells) {
    if (!revealAll && cell.side !== state.mySide && !state.outposts.some(op => op.side === cell.side && op.x === cell.col && op.y === cell.row && isOutpostVisible(op, state, visibleCells))) continue
    const stage = fortificationStage(cell.value)
    const x0 = cell.col * cw, y0 = ty(cell.row, ch, flip)
    const color = teamPalette(cell.side).line
    const strokes = Math.max(1, stage)
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(1.2, Math.min(cw, ch) * 0.045)
    for (let i = 0; i < strokes; i++) {
      const y = y0 + ch * (0.9 - i * 0.09), teeth = 5, left = x0 + cw * 0.18, width = cw * 0.64
      ctx.globalAlpha = stage === 0 ? 0.18 + 0.3 * cell.value / FIELD_WORKS_CONFIG.stages[0].threshold : 0.62
      ctx.beginPath()
      for (let t = 0; t <= teeth; t++) {
        const px = left + width * t / teeth, py = y + (t % 2 ? -ch * 0.035 : 0)
        if (t === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.stroke()
    }
    if (linksActive(state) && cell.side === state.mySide && cell.value > FIELD_WORKS_CONFIG.jamThreshold
      && state.outposts.some(op => op.side === cell.side && op.ready && op.x === cell.col && op.y === cell.row)) {
      const r = FIELD_WORKS_CONFIG.jamRadius
      ctx.globalAlpha = 0.35
      ctx.lineWidth = 1
      ctx.setLineDash([2, 4])
      const top = flip ? ty(cell.row + r, ch, flip) : ty(cell.row - r, ch, flip)
      ctx.strokeRect((cell.col - r) * cw + 2, top + 2, (2 * r + 1) * cw - 4, (2 * r + 1) * ch - 4)
      ctx.setLineDash([])
    }
  }
  ctx.restore()
}

/** Field rules: the last report of an enemy no longer seen stays where it was
 * reported, fading with its age; a sweep shows how old it is. Revision 1: links
 * mode only, for 16 s. Revision 2: both field modes, until own observers find
 * the place empty; it fades over a minute to a faint, never invisible mark. */
const STALE_FADE_SECONDS = 60
function drawStaleReports(ctx: CanvasRenderingContext2D, state: GameState, cw: number, ch: number, flip: boolean): void {
  if (!state.fieldIntel || (!linksActive(state) && !fieldRevision2(state))) return
  const enemy: Side = state.mySide === 'blue' ? 'red' : 'blue'
  const current = new Set(fieldForces(state).filter(f => f.side === enemy && knownForce(state, state.mySide, f)).map(f => f.id.replace(/:outpost$/, '')))
  const palette = teamPalette(enemy), fade = fieldRevision2(state) ? STALE_FADE_SECONDS : CONTACT_LIFETIME
  ctx.save()
  for (const report of state.fieldIntel.contacts) {
    if (report.side !== state.mySide || current.has(report.key)) continue
    const age = staleReportAge(state, state.mySide, report.key)
    if (age === undefined || Math.abs(age - (state.time - report.observedAt)) > 1e-9) continue
    const share = Math.min(1, age / fade)
    const x = report.x * cw + cw / 2, y = cy(report.y, ch, flip), radius = Math.min(cw, ch) * 0.3
    ctx.globalAlpha = 0.65 * (1 - share) + (fieldRevision2(state) ? 0.25 : 0.15)
    ctx.strokeStyle = palette.line
    ctx.lineWidth = 1.5
    ctx.setLineDash([3, 3])
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = palette.tile
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.arc(x, y, radius * 0.55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * share)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

/** Field links: an own order still on its way to an unlinked post is a thin
 * dashed line from the post to the target (no text). */
function drawDelayedOrders(ctx: CanvasRenderingContext2D, state: GameState, cw: number, ch: number, flip: boolean): void {
  const orders = state.fieldWorks!.orders.filter(order => order.side === state.mySide)
  if (!orders.length) return
  ctx.save()
  ctx.strokeStyle = teamPalette(state.mySide).line
  ctx.globalAlpha = 0.55
  ctx.lineWidth = 1.5
  ctx.setLineDash([4, 5])
  for (const order of orders) {
    ctx.beginPath()
    ctx.moveTo(order.fromX * cw + cw / 2, cy(order.fromY, ch, flip))
    ctx.lineTo(order.toX * cw + cw / 2, cy(order.toY, ch, flip))
    ctx.stroke()
  }
  ctx.restore()
}
