import { t as translateText } from '../i18n'
import {crossingAxis} from '../core/maps/workshopCrossings'
import { tileInfo, WORKSHOP_COLS as COLS, WORKSHOP_ROWS as ROWS, type EditorMap } from '../core/maps/mapWorkshop'
import { itemById, type WorkshopVisual } from '../core/maps/workshopCatalog'

const PIXELS_PER_CELL = 28
// History may retain dozens of recipes. Keep at most two GPU-backed sheets alive.
const surfaces = new Map<EditorMap, HTMLCanvasElement>()
type RGB = [number, number, number]
type CellInfo = ReturnType<typeof tileInfo>

const palette: Record<WorkshopVisual, RGB> = {
  open: [150, 151, 112], field: [170, 151, 99], woods: [73, 103, 76],
  wetland: [95, 130, 113], water: [75, 122, 135], rock: [151, 142, 118],
  sand: [183, 166, 123], road: [150, 151, 112], trail: [150, 151, 112],
  rail: [150, 151, 112], bridge: [75, 122, 135], building: [155, 148, 126],
  industry: [151, 145, 127],
}

function random(seed: number, a: number, b: number): number {
  let bits = Math.imul(a + 119, 0x1b873593) ^ Math.imul(b + 37, 0x5bd1e995) ^ seed
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b)
  return ((bits ^ (bits >>> 13)) >>> 0) / 4294967296
}

function ease(t: number) { return t * t * (3 - 2 * t) }
function clamp(n: number, low: number, high: number) { return Math.max(low, Math.min(n, high)) }

// Interpolate the coarse game elevations with continuous slopes. Extend the
// last measured slope to the outer half-cell so contours reach the map frame.
function heightRibbon(samples: Float32Array, count: number): Float32Array {
  const output = new Float32Array(count * PIXELS_PER_CELL)
  const at = (i: number) => i < 0 ? samples[0] + i * (samples[1] - samples[0])
    : i >= count ? samples[count - 1] + (i - count + 1) * (samples[count - 1] - samples[count - 2]) : samples[i]
  for (let i = 0; i < output.length; i++) {
    const t = (i + .5) / PIXELS_PER_CELL - .5, k = Math.floor(t), f = t - k
    const a = at(k), b = at(k + 1), ma = (b - at(k - 1)) / 2, mb = (at(k + 2) - a) / 2
    output[i] = a + f * (ma + f * (3 * (b-a) - 2*ma - mb + f * (ma + mb - 2*(b-a))))
  }
  return output
}

function reliefSamples(heights: number[]): Float32Array {
  const width = COLS * PIXELS_PER_CELL
  const strips = Array.from({length: ROWS}, (_, row) =>
    heightRibbon(new Float32Array(heights.slice(row * COLS, (row + 1) * COLS)), COLS))
  const surface = new Float32Array(width * ROWS * PIXELS_PER_CELL)
  for (let x = 0; x < width; x++) {
    const column = heightRibbon(new Float32Array(strips.map(row => row[x])), ROWS)
    for (let y = 0; y < column.length; y++) surface[y * width + x] = column[y]
  }
  return surface
}

// A painted cover or height samples the same smooth, slightly irregular footprint.
// The centre of a cell always retains its authored terrain.
function paintRelief(ctx: CanvasRenderingContext2D, map: EditorMap, cells: CellInfo[]): void {
  const { width, height } = ctx.canvas
  const image = ctx.createImageData(width, height)
  const heights = cells.map(c => c.elevationM)
  const surface = reliefSamples(heights)
  const terrain = cells.map(c => c.underlay)
  const water = terrain.map(v => Number(v === 'water'))
  const forest = terrain.map(v => Number(v === 'woods'))
  const colors = terrain.map((v, i) => {
    const delta = random(map.seed, i, 28) * 12 - 6
    return palette[v].map(shade => shade + delta)
  })
  const minimum = Math.min(...heights), span = Math.max(...heights) - minimum
  const interval = Math.max(4, Math.ceil(span / 22))
  const phase = random(map.seed, 0, 0) * 24
  const gridStep = PIXELS_PER_CELL
  const pixel = image.data
  const across = Array.from({ length: width }, (_, px) => {
    const x = (px + .5) / gridStep
    return { x, wave: Math.sin(Math.PI * (x - .5)), bend: .09 * Math.sin(x * 3.7 - phase) + .04 * Math.sin(x * 7.1 + phase),
      tint: x + Math.sin(x * 2.9 + phase), stipple: Math.sin(px * .7) }
  })

  for (let py = 0; py < height; py++) {
    const y = (py + 0.5) / gridStep
    const bendX = .12 * Math.sin(y * 3.3 + phase) + .05 * Math.sin(y * 6.1 - phase)
    const waveY = Math.sin(Math.PI * (y - .5))
    const rowOffset = py * width
    for (let px = 0; px < width; px++) {
      const sample = across[px], { x } = sample
      const sx = clamp(x - .5 + bendX * sample.wave, 0, COLS - 1)
      const sy = clamp(y - .5 + sample.bend * waveY, 0, ROWS - 1)
      const col = Math.floor(sx), row = Math.floor(sy)
      const a = row * COLS + col, b = col === COLS - 1 ? a : a + 1
      const c = row === ROWS - 1 ? a : a + COLS, d = row === ROWS - 1 ? b : b + COLS
      const fx = sx - col, fy = sy - row
      const tx = ease(fx), ty = ease(fy)
      const wa = (1 - tx) * (1 - ty), wb = tx * (1 - ty), wc = (1 - tx) * ty, wd = tx * ty
      const n = rowOffset + px, z = surface[n]
      const dx = (surface[px + 1 < width ? n + 1 : n] - surface[px > 0 ? n - 1 : n]) * gridStep / 2
      const dy = (surface[py + 1 < height ? n + width : n] - surface[py > 0 ? n - width : n]) * gridStep / 2
      const slope = Math.hypot(dx, dy)
      const lake = water[a] * wa + water[b] * wb + water[c] * wc + water[d] * wd
      const canopy = forest[a] * wa + forest[b] * wb + forest[c] * wc + forest[d] * wd
      const grain = random(map.seed, px, py) - .5
      let shade = grain * 7 + 2.8 * Math.sin(y * 2.3 + sample.tint)
      // Elevation tint, slope steepness and contours keep the same meaning after a half-turn.
      shade += (clamp((z - minimum) / Math.max(40, span), 0, 1) * 26 - Math.min(20, slope * .20)) * (1 - lake)
      if (slope > .1 && lake < .48) {
        const level = Math.round(z / interval)
        const distance = Math.abs(z - level * interval) * gridStep / slope
        const primary = level % 4 === 0
        shade -= clamp(1 - distance / (primary ? 1.35 : .85), 0, 1) * (primary ? 38 : 26)
      }
      if (lake > .44 && lake < .54) shade += 16 * (1 - Math.abs(lake - .49) / .05)
      if (lake > .52) shade += 2.5 * Math.sin(py * .74 + Math.sin(x * 7 + y))
      shade += canopy * (sample.stipple * Math.sin(py * .91 + x) * 3 + grain * 5)
      const offset = n * 4
      for (let channel = 0; channel < 3; channel++) {
        pixel[offset + channel] = colors[a][channel] * wa + colors[b][channel] * wb
          + colors[c][channel] * wc + colors[d][channel] * wd + shade
      }
      pixel[offset + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
}

function paintVegetation(ctx: CanvasRenderingContext2D, map: EditorMap, info: CellInfo, i: number): void {
  const style = info.underlay, col = i % COLS, row = Math.floor(i / COLS)
  if (style !== 'woods' && style !== 'wetland' && style !== 'field') return
  ctx.save()
  ctx.translate(col + .5, row + .5)
  ctx.lineCap = 'round'
  if (style === 'field') {
    ctx.rotate(-.54 + .22 * Math.sin((col + row) * .45))
    ctx.strokeStyle = 'rgba(91,78,48,.3)'
    ctx.lineWidth = .014
    ctx.beginPath()
    for (let k = -3; k <= 3; k++) {
      const x = k * .075, half = .37 - Math.abs(k) * .035
      ctx.moveTo(x, -half); ctx.lineTo(x, half)
    }
    ctx.stroke()
  } else {
    const count = style === 'woods' ? 22 : 9
    for (let k = 0; k < count; k++) {
      const x = random(map.seed, i, 3 * k) - .5, y = random(map.seed, i, 3 * k + 1) - .5
      if (x * x + y * y > .27) continue
      const size = .022 + random(map.seed, i, 3 * k + 2) * .045
      ctx.beginPath()
      if (style === 'woods') {
        ctx.fillStyle = 'rgba(34,60,44,.37)'
        ctx.ellipse(x, y, size, size * .82, -.38, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.fillStyle = 'rgba(155,171,117,.37)'
        ctx.ellipse(x, y, size * .74, size * .61, -.38, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.strokeStyle = 'rgba(48,86,80,.51)'
        ctx.lineWidth = .021
        ctx.moveTo(x - size, y); ctx.lineTo(x + size, y)
        ctx.moveTo(x - .015, y); ctx.lineTo(x - .045, y - .067)
        ctx.moveTo(x, y); ctx.lineTo(x + .017, y - .092)
        ctx.stroke()
      }
    }
  }
  ctx.restore()
}

const settlementSize: Record<string, number> = {
  farmstead: 2, hamlet: 4, village: 6, township: 8, town: 10, city: 12, 'large-city': 15, metro: 18,
}

function paintBuildings(ctx: CanvasRenderingContext2D, map: EditorMap, info: CellInfo, i: number, showMarks: boolean): void {
  const { settlement, infrastructure } = info
  const infra = infrastructure && itemById.get(infrastructure)
  const industrial = !!infra && (infra.visual === 'industry' || infrastructure === 'station')
  const count = settlement ? settlementSize[settlement] ?? 3 : 0
  if (!count && !industrial && !(infra && infra.visual === 'building')) return
  ctx.save()
  ctx.translate(i % COLS + .5, Math.floor(i / COLS) + .5)
  ctx.rotate(-.2 + .13 * Math.sin((i % COLS) * .65))
  const columns = Math.ceil(Math.sqrt(count)), rows = Math.ceil(count / columns)
  for (let k = 0; k < count; k++) {
    const x = (k % columns - (columns - 1) / 2) * .16
    const y = (Math.floor(k / columns) - (rows - 1) / 2) * .17
    const w = .074 + .056 * random(map.seed, i, k)
    const h = .063 + .033 * random(map.seed, i, k + 127)
    ctx.fillStyle = '#675e4e'
    ctx.fillRect(x - w / 2 - .013, y - h / 2 - .013, w + .026, h + .026)
    ctx.fillStyle = k % 3 === 0 ? '#caba99' : '#dfcfad'
    ctx.fillRect(x - w / 2, y - h / 2, w, h)
  }
  if (industrial || infra && infra.visual === 'building') {
    // Keep an authored facility visible when placed over a settlement.
    const shift = count ? .21 : 0
    ctx.translate(shift, shift)
    ctx.fillStyle = '#635d52'
    ctx.fillRect(-.23, -.27, .44, .51)
    ctx.fillStyle = '#c7c0aa'
    ctx.fillRect(-.20, -.23, .14, .42)
    ctx.fillRect(-.015, -.21, .19, .19)
    ctx.fillStyle = '#a3a896'
    ctx.fillRect(.005, .02, .15, .16)
    if (showMarks && infra && infra.mark) {
      ctx.fillStyle = '#f2ead2'
      ctx.strokeStyle = '#454b40'
      ctx.lineWidth = .055
      ctx.font = 'bold .24px sans-serif'
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.strokeText(translateText(infra.mark), 0, 0)
      ctx.fillText(translateText(infra.mark), 0, 0)
    }
  }
  ctx.restore()
}

const offsets = [[0,-1],[1,0],[0,1],[-1,0],[1,-1],[1,1],[-1,1],[-1,-1]] as const
type Link = [number, number]

function paintRoutes(ctx: CanvasRenderingContext2D, tiles: CellInfo[]): void {
  const routes = tiles.map(tile => {
    const item = tile.infrastructure && itemById.get(tile.infrastructure)
    return item && (item.linear || item.id === 'station') ? item : undefined
  })
  const line = (links: Link[], color: string, width: number, dash: number[] = []) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.setLineDash(dash)
    ctx.beginPath()
    for (const [x,y] of links) { ctx.moveTo(0, 0); ctx.lineTo(x, y) }
    ctx.stroke()
  }
  for (let i = 0; i < routes.length; i++) {
    const item = routes[i]
    if (!item) continue
    const col = i % COLS, row = Math.floor(i / COLS)
    const joins = (dx: number, dy: number) => {
      if (col + dx < 0 || col + dx >= COLS || row + dy < 0 || row + dy >= ROWS) return false
      const other = routes[(row + dy) * COLS + col + dx]
      return !!other && (item.visual === 'bridge' || other.visual === 'bridge' || (item.visual === 'rail') === (other.visual === 'rail'))
    }
    const links: Link[] = []
    if (item.visual === 'bridge') {
      const [dx,dy] = crossingAxis(tiles,i)
      links.push([-dx/2,-dy/2],[dx/2,dy/2])
    }
    if (item.visual !== 'bridge') {
      for (const [dx, dy] of offsets) {
        if (joins(dx, dy) && !(dx && dy && (joins(dx, 0) || joins(0, dy)))) links.push([dx / 2, dy / 2])
      }
    }
    if (links.length === 0) links.push([-.37, .09], [.37, -.09])
    ctx.save()
    ctx.translate(col + .5, row + .5)
    ctx.lineCap = 'round'
    if (item.visual === 'trail') {
      line(links, '#867552', .052)
      line(links, '#dfca96', .032, [.09,.055])
    } else if (item.visual === 'rail') {
      line(links, '#544f44', .096, [.047,.062])
      line(links, '#ded8ba', .038)
    } else {
      const broad = item.visual === 'bridge' || item.id === 'highway'
      line(links, item.id === 'ford' ? '#52868d' : '#706650', broad ? .164 : .108)
      line(links, item.id === 'ford' ? '#ceddd4' : '#e7cea0', broad ? .089 : .058, item.id === 'tunnel' || item.id === 'ford' ? [.09,.055] : [])
      if (item.id === 'highway') line(links, '#b29c72', .021)
      if (item.visual === 'bridge' && item.id !== 'ford') line(links, '#78694e', .118, [.026,.10])
    }
    ctx.restore()
  }
}

// Manual terrain parameters are part of the same project as painted objects.
// Project them onto the same surface in the editor, the image guide and a repaired plate.
export function surfaceCell(map: EditorMap, index: number): CellInfo {
  const tile = tileInfo(map, index)
  const manual = map.cells[index].overrides
  if (!manual) return tile
  const layers = tile.cell.layers
  let underlay = tile.underlay
  if (manual.layers?.water !== undefined) {
    if (layers.water === 'river' || layers.water === 'pond') underlay = 'water'
    else if (layers.water === 'wetland') underlay = 'wetland'
    else if (underlay === 'water' || underlay === 'wetland') underlay = 'open'
  }
  if (underlay !== 'water' && manual.layers?.vegetation !== undefined) {
    if (layers.vegetation !== 'none') underlay = 'woods'
    else if (underlay === 'woods') underlay = 'open'
  }
  if (underlay === 'open' && (manual.layers?.surface === 'rough' || ['ridge','slope','gully','pit','spoil-tip'].includes(manual.relief ?? ''))) underlay = 'rock'
  let infrastructure = tile.infrastructure, settlement = tile.settlement
  if (manual.layers?.structures !== undefined) {
    const item = infrastructure && itemById.get(infrastructure)
    if (item && !item.linear && item.id !== 'station') infrastructure = undefined
    settlement = layers.structures === 'buildings' ? settlement ?? 'farmstead' : undefined
    if (layers.structures === 'industrial') infrastructure ??= 'plant'
    if (layers.structures === 'ruins') infrastructure ??= 'ruin'
  }
  const item = infrastructure && itemById.get(infrastructure)
  if (manual.layers?.road === 'road' && !infrastructure) infrastructure = 'road'
  if (manual.layers?.road === 'none' && item && item.visual === 'road') infrastructure = undefined
  return {...tile, underlay, infrastructure, settlement}
}

function makeSurface(map: EditorMap, showMarks = true): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = COLS * PIXELS_PER_CELL
  canvas.height = ROWS * PIXELS_PER_CELL
  const ctx = canvas.getContext('2d')!
  const tiles = map.cells.map((_, index) => surfaceCell(map, index))
  paintRelief(ctx, map, tiles)
  ctx.scale(PIXELS_PER_CELL, PIXELS_PER_CELL)
  tiles.forEach((info, index) => paintVegetation(ctx, map, info, index))
  tiles.forEach((info, index) => paintBuildings(ctx, map, info, index, showMarks))
  paintRoutes(ctx, tiles)
  if (!showMarks) return canvas
  ctx.lineCap = 'round'
  for (let i = 0; i < tiles.length; i++) {
    if (!tiles[i].blocked) continue
    const x = i % COLS + .5, y = Math.floor(i / COLS) + .5
    ctx.beginPath()
    ctx.moveTo(x - .14, y - .14); ctx.lineTo(x + .14, y + .14)
    ctx.moveTo(x + .14, y - .14); ctx.lineTo(x - .14, y + .14)
    ctx.strokeStyle = 'rgba(62,48,39,.76)'; ctx.lineWidth = .09; ctx.stroke()
    ctx.strokeStyle = '#edb9a0'; ctx.lineWidth = .042; ctx.stroke()
  }
  return canvas
}

/** The briefing and editor share this terrain sheet; tools and coordinates are separate overlays. */
export function drawEditorSurface(ctx: CanvasRenderingContext2D, map: EditorMap, width: number, height: number, showGrid = false): void {
  if (width <= 0 || height <= 0) return
  let sheet = surfaces.get(map)
  if (sheet) {
    surfaces.delete(map)
  } else {
    if (surfaces.size >= 2) {
      const oldest = surfaces.entries().next().value
      if (oldest) {
        oldest[1].width = oldest[1].height = 1
        surfaces.delete(oldest[0])
      }
    }
    sheet = makeSurface(map)
  }
  surfaces.set(map, sheet)
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(sheet, 0, 0, width, height)
  if (showGrid) {
    ctx.lineWidth = Math.max(.5, Math.min(width / COLS, height / ROWS) / 45)
    ctx.strokeStyle = 'rgba(38,48,39,.28)'
    ctx.beginPath()
    for (let col = 1; col < COLS; col++) { const x = col * width / COLS; ctx.moveTo(x, 0); ctx.lineTo(x, height) }
    for (let row = 1; row < ROWS; row++) { const y = row * height / ROWS; ctx.moveTo(0, y); ctx.lineTo(width, y) }
    ctx.stroke()
  }
  ctx.restore()
}
