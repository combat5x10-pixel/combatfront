import { Application, UPDATE_PRIORITY } from 'pixi.js'
import { COMBAT_VIEW } from './viewport'
import { readGameViewport, VIEWPORT_SETTLED } from './lockedViewport'

/**
 * Pixi application + a separate 2D canvas for game-mechanic rendering.
 *
 * - The Pixi canvas hosts menu scenes (Lobby, Waiting, End).
 * - The game canvas hosts mechanic.render(ctx, …). Only one of the two
 *   is visible at any time, switched by sceneManager.
 *
 * Both canvases share a single viewport-fit scaling helper so the active one
 * scales to fill the window while preserving its logical aspect ratio.
 */
export interface AppHandles {
  app: Application
  gameCanvas: HTMLCanvasElement
  /** Device pixel ratio used for both renderer resolution and game canvas. */
  dpr: number
  /** Resize both internal buffers + CSS to a new logical resolution. */
  resizeViewport(width: number, height: number): void
  /** Show pixi canvas, hide game canvas. */
  showPixi(): void
  /** Show game canvas, hide pixi canvas. */
  showGame(): void
  /** DOM screens need neither canvas nor the Pixi render loop. */
  showDom(): void
}

const DEFAULT_W = 540
const DEFAULT_H = 960
const GAME_HUD_HEIGHT = COMBAT_VIEW.bottomHeight

let safeAreaProbe: HTMLDivElement | null = null
export function readSafeAreaInsets(): { top: number; right: number; bottom: number; left: number } {
  const probe = safeAreaProbe ?? document.createElement('div')
  if (!probe.isConnected) {
    probe.style.cssText = [
      'position:fixed',
      'visibility:hidden',
      'pointer-events:none',
      'padding-top:env(safe-area-inset-top)',
      'padding-right:env(safe-area-inset-right)',
      'padding-bottom:env(safe-area-inset-bottom)',
      'padding-left:env(safe-area-inset-left)',
    ].join(';')
    document.body.appendChild(probe)
    safeAreaProbe = probe
  }
  const style = getComputedStyle(probe)
  const result = {
    top: Number.parseFloat(style.paddingTop) || 0,
    right: Number.parseFloat(style.paddingRight) || 0,
    bottom: Number.parseFloat(style.paddingBottom) || 0,
    left: Number.parseFloat(style.paddingLeft) || 0,
  }
  return result
}

export async function bootApp(): Promise<AppHandles> {
  const app = new Application()
  // Cap the raster buffer: the fitted mobile field is smaller than 540 CSS px.
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5)

  // Menus use text and flat shapes; Canvas2D avoids GPU initialization and
  // driver failures after returning from a mobile authentication window.
  await app.init({
    preference: 'canvas',
    width: DEFAULT_W,
    height: DEFAULT_H,
    background: 0x0a0a0a,
    antialias: false,
    resolution: dpr,
    autoDensity: false, // we drive CSS sizing ourselves
  })

  const pixiCanvas = app.canvas
  pixiCanvas.style.display = 'block'
  document.body.appendChild(pixiCanvas)

  const gameCanvas = document.createElement('canvas')
  gameCanvas.style.display = 'none'
  gameCanvas.style.background = '#0a0a0a'
  document.body.appendChild(gameCanvas)

  // Active canvas tracking — viewport-fit recomputes only the visible one.
  let activeCanvas: HTMLCanvasElement = pixiCanvas
  let activeIsGame = false
  let logicalW = DEFAULT_W
  let logicalH = DEFAULT_H

  function applyCssFit(canvas: HTMLCanvasElement, w: number, h: number): void {
    const { width: vw, height: vh } = readGameViewport()
    const safe = readSafeAreaInsets()
    const safeWidth = Math.max(1, vw - safe.left - safe.right)
    const reservedBottom = activeIsGame ? GAME_HUD_HEIGHT + safe.bottom : safe.bottom
    const safeHeight = Math.max(1, vh - safe.top - reservedBottom)
    const scale = Math.min(safeWidth / w, safeHeight / h)
    const cssWidth = w * scale
    const cssHeight = h * scale
    const blockHeight = cssHeight + (activeIsGame ? GAME_HUD_HEIGHT + safe.bottom : 0)
    const availableBlockHeight = activeIsGame
      ? vh - safe.top
      : vh - safe.top - safe.bottom
    const left = safe.left + (safeWidth - cssWidth) / 2
    const top = safe.top + Math.max(0, (availableBlockHeight - blockHeight) / 2)

    canvas.style.position = 'fixed'
    canvas.style.left = `${left}px`
    canvas.style.top = `${top}px`
    canvas.style.width = `${cssWidth}px`
    canvas.style.height = `${cssHeight}px`

    // HTML HUD stays on the exact logical bars reserved inside the game canvas.
    const rootStyle = document.documentElement.style
    rootStyle.setProperty('--game-frame-left', `${left}px`)
    rootStyle.setProperty('--game-frame-top', `${top}px`)
    rootStyle.setProperty('--game-frame-width', `${cssWidth}px`)
    rootStyle.setProperty('--game-frame-height', `${cssHeight}px`)
    rootStyle.setProperty('--game-logical-width', `${w}px`)
    rootStyle.setProperty('--game-frame-scale', scale.toString())
    rootStyle.setProperty('--game-bottom-panel-top', `${top + cssHeight}px`)
    rootStyle.setProperty('--game-safe-bottom', `${activeIsGame ? safe.bottom : 0}px`)
    rootStyle.setProperty('--game-menu-left', `${left + (w - 52) * scale}px`)
    rootStyle.setProperty('--lobby-map-left', `${left + 50 * scale}px`)
    rootStyle.setProperty('--lobby-map-top', `${top + 300 * scale}px`)
    rootStyle.setProperty('--lobby-map-width', `${440 * scale}px`)
  }

  function resizeViewport(width: number, height: number): void {
    logicalW = width
    logicalH = height

    // Pixi internal buffer
    app.renderer.resize(width, height)

    // 2D game canvas — internal buffer at DPR for crisp rendering;
    // mechanic.render uses logical coords, ctx is pre-scaled.
    gameCanvas.width = width * dpr
    gameCanvas.height = height * dpr
    const ctx = gameCanvas.getContext('2d')
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    applyCssFit(activeCanvas, width, height)
  }

  function showPixi(): void {
    app.ticker.remove(app.render, app)
    app.ticker.add(app.render, app, UPDATE_PRIORITY.LOW)
    app.ticker.maxFPS = 60
    app.ticker.start()
    activeCanvas = pixiCanvas
    activeIsGame = false
    pixiCanvas.style.display = 'block'
    gameCanvas.style.display = 'none'
    applyCssFit(pixiCanvas, logicalW, logicalH)
  }

  function showGame(): void {
    // The hidden Pixi canvas otherwise keeps issuing a second GPU render.
    app.ticker.remove(app.render, app)
    app.ticker.maxFPS = 30
    activeCanvas = gameCanvas
    activeIsGame = true
    pixiCanvas.style.display = 'none'
    gameCanvas.style.display = 'block'
    applyCssFit(gameCanvas, logicalW, logicalH)
  }

  function showDom(): void {
    app.ticker.remove(app.render, app)
    app.ticker.stop()
    app.ticker.maxFPS = 30
    activeCanvas = pixiCanvas
    activeIsGame = false
    pixiCanvas.style.display = 'none'
    gameCanvas.style.display = 'none'
  }

  let resizeFrame = 0
  const refitActiveCanvas = () => {
    if (resizeFrame || activeCanvas.style.display === 'none') return
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0
      if (activeCanvas.style.display !== 'none') applyCssFit(activeCanvas, logicalW, logicalH)
    })
  }
  window.addEventListener('resize', refitActiveCanvas)
  window.visualViewport?.addEventListener('resize', refitActiveCanvas)
  window.addEventListener(VIEWPORT_SETTLED, refitActiveCanvas)

  resizeViewport(DEFAULT_W, DEFAULT_H)

  return { app, gameCanvas, dpr, resizeViewport, showPixi, showGame, showDom }
}
