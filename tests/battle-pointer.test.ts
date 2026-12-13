import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GameScene } from '../src/scenes/GameScene'

class Canvas extends EventTarget {
  captured = new Set<number>()
  layoutReads = 0
  failCapture = false
  getBoundingClientRect() {
    this.layoutReads++
    return { left: 0, top: 0, width: 540, height: 960 }
  }
  setPointerCapture(id: number) {
    if (this.failCapture) throw new Error('touch already cancelled')
    this.captured.add(id)
  }
  hasPointerCapture(id: number) { return this.captured.has(id) }
  releasePointerCapture(id: number) {
    this.captured.delete(id)
    this.dispatchEvent(pointer('lostpointercapture', id))
  }
}

function pointer(type: string, id: number, x = 10, y = 100): Event {
  return Object.assign(new Event(type), {
    pointerId: id, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true,
  })
}

function fixture() {
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const win = new EventTarget()
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  Object.assign(globalThis, { window: win, document: doc })
  const scene = new GameScene() as any
  const canvas = new Canvas()
  const calls: string[] = []
  const abort = new AbortController()
  scene.ctx = { app: { gameCanvas: canvas } }
  scene.gameState = { selectedBaseId: null, troopPercent: 100 }
  scene.inputReady = true
  scene.mechanic = {
    worldToGrid: (x: number, y: number) => ({ col: Math.floor(x / 54), row: Math.floor(y / 48) }),
    clearDrag: () => calls.push('clear'),
    onDragMove: () => calls.push('preview'),
    handleDrag: () => { calls.push('drag'); return null },
    handleTap: () => { calls.push('tap'); return null },
  }
  scene.setupInput(abort.signal)
  return { scene, canvas, calls, win, doc, close() {
    abort.abort()
    Object.assign(globalThis, { window: previousWindow, document: previousDocument })
  } }
}

test('quick swipe issues a drag even when busy frames skip all pointermove events', () => {
  const f = fixture()
  try {
    f.canvas.dispatchEvent(pointer('pointerdown', 1))
    f.canvas.dispatchEvent(pointer('pointerup', 1, 160, 250))
    assert.equal(f.calls.includes('drag'), true)
    assert.equal(f.calls.includes('tap'), false)
    assert.equal(f.canvas.captured.size, 0)
    f.canvas.dispatchEvent(pointer('pointerdown', 2))
    f.canvas.dispatchEvent(pointer('pointerup', 2, 12, 102))
    assert.equal(f.calls.filter(call => call === 'tap').length, 1)
  } finally { f.close() }
})

test('lost capture, backgrounding and failed capture allow the very next touch', () => {
  const f = fixture()
  try {
    for (const cancel of [
      () => f.canvas.releasePointerCapture(1),
      () => f.canvas.dispatchEvent(pointer('pointercancel', 1)),
      () => f.win.dispatchEvent(new Event('blur')),
      () => { f.doc.visibilityState = 'hidden'; f.doc.dispatchEvent(new Event('visibilitychange')) },
    ]) {
      f.canvas.dispatchEvent(pointer('pointerdown', 1))
      cancel()
      f.canvas.dispatchEvent(pointer('pointerdown', 2))
      f.canvas.dispatchEvent(pointer('pointerup', 2))
    }
    f.canvas.failCapture = true
    f.canvas.dispatchEvent(pointer('pointerdown', 3))
    f.canvas.failCapture = false
    f.canvas.dispatchEvent(pointer('pointerdown', 4))
    f.canvas.dispatchEvent(pointer('pointerup', 4))
    assert.equal(f.calls.filter(call => call === 'tap').length, 5)
  } finally { f.close() }
})

test('dragging reads canvas layout once and command failures cannot lock the next gesture', () => {
  const f = fixture()
  try {
    f.canvas.dispatchEvent(pointer('pointerdown', 1))
    for (let i = 0; i < 100; i++) f.canvas.dispatchEvent(pointer('pointermove', 1, 100 + i, 200))
    f.scene.mechanic.handleDrag = () => { throw new Error('command failed') }
    assert.throws(() => f.scene.onPointerUp(pointer('pointerup', 1, 200, 200)), /command failed/)
    assert.equal(f.canvas.layoutReads, 1)
    assert.equal(f.canvas.captured.size, 0)
    f.canvas.dispatchEvent(pointer('pointerdown', 2))
    f.canvas.dispatchEvent(pointer('pointerup', 2))
    assert.equal(f.calls.includes('tap'), true)
  } finally { f.close() }
})
