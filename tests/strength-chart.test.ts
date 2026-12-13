import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountStrengthChart, type StrengthChartOptions } from '../src/ui/strengthChart'
import { openBrigadeDebrief } from '../src/ui/brigadeDebrief'
import { createBrigade } from '../src/game/brigade/model'
import { ensureBrigadeRecording } from '../src/game/brigade/debrief'
import { buildBrigadeStrengthTimeline, type StrengthTimeline } from '../src/game/strengthTimeline'

// Event-target fixture for the actual UI handlers. Layout and native touch
// gestures still require browser QA; no canvas rendering is exercised here.
class Element extends EventTarget {
  nodes = new Map<string, Element>()
  style = { display: '', width: '' }
  classList = { toggle() {} }
  dataset: Record<string, string> = {}
  attributes = new Map<string, string>()
  textContent = ''
  className = ''
  value = ''
  title = ''
  removed = false
  disabled = false
  hidden = false
  scrollLeft = 0
  scrollWidth = 480
  capturedPointers = new Set<number>()
  clientWidth = 0
  clientHeight = 0
  offsetHeight = 0
  markup = ''
  constructor(readonly selector = '') { super() }
  set innerHTML(value: string) { this.markup = value; this.nodes.clear() }
  get innerHTML() { return this.markup }
  setAttribute(name: string, value: string) { this.attributes.set(name, value) }
  getAttribute(name: string) { return this.attributes.get(name) ?? null }
  setPointerCapture(id: number) { this.capturedPointers.add(id) }
  hasPointerCapture(id: number) { return this.capturedPointers.has(id) }
  releasePointerCapture(id: number) { this.capturedPointers.delete(id) }
  dispatchEvent(event: Event) {
    const result = super.dispatchEvent(event)
    ;(this as any)[`on${event.type}`]?.(event)
    return result
  }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')) }
  append(..._nodes: Element[]) {}
  prepend(..._nodes: Element[]) {}
  after(..._nodes: Element[]) {}
  remove() { this.removed = true }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.selector === '.strength-plot' ? 480 : 0, height: 0 } }
  querySelector(selector: string): Element | null {
    if (selector === 'canvas' && !this.markup.includes('<canvas')) return null
    if (!this.nodes.has(selector)) {
      const node = new Element(selector)
      if (selector === '.strength-chart') node.innerHTML = this.markup
      this.nodes.set(selector, node)
    }
    return this.nodes.get(selector)!
  }
  querySelectorAll(selector: string): Element[] {
    if (selector !== '[data-strength-moment]') return []
    return [...this.markup.matchAll(/data-strength-moment="(\d+)"/g)].map(match => {
      const node = this.querySelector(`[data-strength-moment="${match[1]}"]`)!
      node.dataset.strengthMoment = match[1]
      return node
    })
  }
}

const timeline: StrengthTimeline = {
  revision: 1, scope: 'total-troops', sourceFrames: 3, startSeconds: 0, endSeconds: 20,
  maxGapSeconds: 10, sampleIntervalSeconds: 10, counting: 'floor-sum-of-recorded-troops',
  coverage: { complete: true, notes: [], gaps: [], eventsAvailable: 0, eventsComplete: true },
  samples: [{ seconds: 0, blue: 100, red: 100 }, { seconds: 10, blue: 80, red: 90 }, { seconds: 20, blue: 60, red: 85 }],
  moments: [{ id: 'loss', seconds: 20, startSeconds: 10, endSeconds: 20,
    evidenceStartSeconds: 5, evidenceEndSeconds: 20,
    before: { seconds: 10, blue: 80, red: 90 }, after: { seconds: 20, blue: 60, red: 85 },
    title: 'Изменение', description: 'Потери', events: [], eventsAvailable: 0, eventsOmitted: 0, limitedEvidence: false }],
}

function chart(options: StrengthChartOptions) {
  const container = new Element()
  const handle = mountStrengthChart(container as unknown as HTMLElement, timeline, options)
  return { handle, root: container.querySelector('.strength-chart')! }
}
function scrub(root: Element, seconds: number) {
  const range = root.querySelector('.strength-range')!
  range.value = String(seconds)
  range.dispatchEvent(new Event('input'))
}

function change(element: Element, value: string | number) {
  element.value = String(value)
  element.dispatchEvent(new Event('change'))
}

function pointer(type: string, x: number, y: number, extra: Record<string, unknown> = {}) {
  return Object.assign(new Event(type, { cancelable: true }), {
    pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0,
    clientX: x, clientY: y, ...extra,
  })
}

function withBrigadeReplay(run: (fixture: {
  root: Element, area: Element, canvas: Element,
  previous: Element, next: Element, settle: (elapsed?: number) => void,
}) => void) {
  const globals = ['document', 'ResizeObserver', 'Image', 'requestAnimationFrame', 'cancelAnimationFrame', 'devicePixelRatio'] as const
  const previousGlobals = Object.fromEntries(globals.map(key => [key, (globalThis as any)[key]]))
  const created: Element[] = []
  const callbacks = new Map<number, FrameRequestCallback>()
  let nextFrame = 0, clock = performance.now() + 1000
  Object.assign(globalThis, {
    document: {
      body: new Element(), hidden: false, querySelector: () => null,
      createElement: () => { const node = new Element(); created.push(node); return node },
    },
    ResizeObserver: class { observe() {} disconnect() {} }, Image: class {},
    requestAnimationFrame: (callback: FrameRequestCallback) => { callbacks.set(++nextFrame, callback); return nextFrame },
    cancelAnimationFrame: (id: number) => callbacks.delete(id), devicePixelRatio: 1,
  })
  let close: (() => void) | undefined
  try {
    const recording = ensureBrigadeRecording(createBrigade({ count: 3, seed: 912, difficulty: 'basic', officers: 'ai' }))
    const first = recording.frames[0]
    recording.durationSeconds = 20
    recording.frames = [first, { ...first, seconds: 10 }, { ...first, seconds: 20 }]
    close = openBrigadeDebrief(recording, 'blue', { onClose() {} })
    const root = created[0]
    scrub(created[1].querySelector('.strength-chart')!, 12)
    root.querySelector('[data-replay]')!.click()
    const settle = (elapsed = 0) => {
      clock += elapsed
      // The fixture has no rendered canvas size. The second frame updates
      // controls through the unchanged-paint fast path without drawing pixels.
      for (let pass = 0; pass < 2; pass++) {
        const pending = [...callbacks.values()]
        callbacks.clear()
        pending.forEach(callback => callback(clock))
      }
    }
    settle()
    run({ root, area: root.querySelector('[data-replay-area]')!, canvas: root.querySelector('canvas')!,
      previous: root.querySelector('[data-sector-prev]')!, next: root.querySelector('[data-sector-next]')!, settle })
  } finally {
    close?.()
    Object.assign(globalThis, previousGlobals)
  }
}

test('chart inspection updates counts repeatedly; only a moment button requests opening a replay', () => {
  const selections: number[] = [], openings: number[] = []
  const { root, handle } = chart({ side: 'blue', onSeek: at => selections.push(at), onMomentSeek: at => openings.push(at) })
  scrub(root, 10)
  scrub(root, 20)
  assert.equal(root.querySelector('[data-strength-side="blue"]')!.textContent, '60')
  assert.equal(root.querySelector('[data-strength-difference]')!.textContent, '−25')
  assert.deepEqual(openings, [])
  root.querySelector('.strength-plot')!.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: 257, pointerType: 'touch' }))
  assert.deepEqual(selections, [10, 20, 10])
  assert.equal(root.querySelector('[data-strength-side="red"]')!.textContent, '90')
  assert.deepEqual(openings, [])
  root.querySelectorAll('[data-strength-moment]')[0].dispatchEvent(new Event('click'))
  assert.deepEqual(openings, [5])
  handle.destroy()
  scrub(root, 20)
  assert.deepEqual(selections, [10, 20, 10, 5], 'destroy removes the old handlers')
})

test('an already-open replay still seeks from the slider, graph and analysis moments', () => {
  const seeks: number[] = []
  const { root, handle } = chart({ compact: true, onSeek: at => seeks.push(at) })
  handle.setTime(12)
  assert.deepEqual(seeks, [], 'playback updates must not feed back into user seek')
  scrub(root, 20)
  root.querySelector('.strength-plot')!.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: 46, pointerType: 'touch' }))
  root.querySelectorAll('[data-strength-moment]')[0].dispatchEvent(new Event('click'))
  assert.deepEqual(seeks, [20, 0, 5])
  handle.destroy()
})

test('brigade report stays open while inspecting; replay starts at the selection and back preserves it', () => {
  const globals = ['document', 'ResizeObserver', 'Image', 'requestAnimationFrame', 'cancelAnimationFrame', 'devicePixelRatio'] as const
  const previous = Object.fromEntries(globals.map(key => [key, (globalThis as any)[key]]))
  const created: Element[] = []
  Object.assign(globalThis, {
    document: { body: new Element(), createElement: () => { const node = new Element(); created.push(node); return node } },
    ResizeObserver: class { observe() {} disconnect() {} }, Image: class {},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, devicePixelRatio: 1,
  })
  let close: (() => void) | undefined
  try {
    const recording = ensureBrigadeRecording(createBrigade({ count: 3, seed: 912, difficulty: 'basic', officers: 'ai' }))
    const first = recording.frames[0]
    recording.durationSeconds = 20
    recording.frames = [first, { ...first, seconds: 10 }, { ...first, seconds: 20 }]
    const expected = buildBrigadeStrengthTimeline(recording).samples[0]
    close = openBrigadeDebrief(recording, 'blue', { onClose() {} })
    const report = created[0], graph = created[1].querySelector('.strength-chart')!
    const originalMarkup = report.innerHTML
    scrub(graph, 10)
    scrub(graph, 20)
    graph.querySelector('.strength-plot')!.dispatchEvent(Object.assign(new Event('pointerdown'), { clientX: 257, pointerType: 'touch' }))
    assert.equal(report.innerHTML, originalMarkup, 'scrubbing must not replace the report with playback')
    assert.match(graph.querySelector('[data-strength-snapshot]')!.textContent, /Время 0:10/)
    assert.equal(graph.querySelector('[data-strength-side="blue"]')!.textContent, String(expected.blue))
    report.querySelector('[data-replay]')!.dispatchEvent(new Event('click'))
    assert.match(report.innerHTML, /br-review-playback/)
    assert.match(report.innerHTML, /data-replay-range[^>]*value="10"/)
    report.querySelector('[data-report]')!.dispatchEvent(new Event('click'))
    assert.match(report.innerHTML, /br-review-sheet/)
    const returnedGraph = created.at(-2)!.querySelector('.strength-chart')!
    assert.match(returnedGraph.querySelector('[data-strength-snapshot]')!.textContent, /Время 0:10/)
  } finally {
    close?.()
    Object.assign(globalThis, previous)
  }
})

test('replay district arrows stay within the recorded front and show neighbouring district labels', () => {
  withBrigadeReplay(({ area, previous, next }) => {
    assert.equal(area.value, '-1')
    assert.equal(previous.hidden, true, 'overview has no tactical previous arrow')
    assert.equal(next.hidden, true, 'overview has no tactical next arrow')
    change(area, 0)
    assert.equal(previous.hidden, false)
    assert.equal(next.hidden, false)
    assert.equal(previous.disabled, true)
    assert.equal(next.disabled, false)
    assert.equal(next.querySelector('small')!.textContent, 'РО 05')
    previous.click()
    assert.equal(area.value, '0', 'first district must not jump to the overview or last district')
    next.click()
    assert.equal(area.value, '1')
    assert.equal(previous.disabled, false)
    assert.equal(previous.querySelector('small')!.textContent, 'РО 04')
    assert.equal(next.querySelector('small')!.textContent, 'РО 06')
    next.click()
    assert.equal(area.value, '2')
    assert.equal(next.disabled, true)
    assert.equal(previous.querySelector('small')!.textContent, 'РО 05')
    next.click()
    assert.equal(area.value, '2', 'last district must not wrap to the first')
    previous.click()
    assert.equal(area.value, '1')
    change(area, -1)
    assert.equal(previous.hidden, true)
    assert.equal(next.hidden, true)
  })
})

test('changing replay districts preserves selected time, pause/play state and speed', () => {
  withBrigadeReplay(({ root, area, previous, next, settle }) => {
    const range = root.querySelector('[data-replay-range]')!
    const play = root.querySelector('[data-play]')!
    const speed = root.querySelector('[data-replay-speed]')!
    change(area, 0)
    settle()
    assert.equal(range.value, '12')
    assert.equal(play.getAttribute('aria-label'), 'Воспроизвести')
    next.click()
    settle()
    assert.equal(range.value, '12', 'a paused switch retains the exact selected timestamp')
    assert.equal(play.getAttribute('aria-label'), 'Воспроизвести')
    change(speed, 4)
    play.click()
    assert.equal(play.getAttribute('aria-label'), 'Пауза')
    previous.click()
    assert.equal(root.querySelector('[data-play]'), play, 'switching does not rebuild playback controls')
    assert.equal(range.value, '12')
    assert.equal(play.getAttribute('aria-label'), 'Пауза')
    settle(100)
    assert.equal(Number(range.value), 12.4, 'recording continues at the chosen 4× speed after switching')
    assert.equal(speed.value, '4')
    play.click()
    next.click()
    settle(100)
    assert.equal(Number(range.value), 12.4)
    assert.equal(play.getAttribute('aria-label'), 'Воспроизвести')
  })
})

test('quick horizontal replay swipes switch districts without requiring pointermove events', () => {
  withBrigadeReplay(({ area, canvas, root, settle }) => {
    change(area, 1)
    canvas.dispatchEvent(pointer('pointerdown', 220, 200))
    canvas.dispatchEvent(pointer('pointerup', 100, 205))
    assert.equal(area.value, '2', 'left swipe selects the next district')
    canvas.dispatchEvent(pointer('pointerdown', 100, 205))
    canvas.dispatchEvent(pointer('pointerup', 220, 200))
    assert.equal(area.value, '1', 'right swipe selects the previous district')
    settle()
    assert.equal(root.querySelector('[data-replay-range]')!.value, '12')
    assert.equal(root.querySelector('[data-play]')!.getAttribute('aria-label'), 'Воспроизвести')
  })
})

test('vertical, cancelled, interrupted and multitouch gestures do not switch replay districts', () => {
  withBrigadeReplay(({ area, canvas }) => {
    change(area, 1)
    const gestures = [
      [pointer('pointerdown', 220, 200), pointer('pointerup', 200, 340)],
      [pointer('pointerdown', 220, 200), pointer('pointerup', 190, 200)],
      [pointer('pointerdown', 220, 200), pointer('pointercancel', 220, 200), pointer('pointerup', 100, 200)],
      [pointer('pointerdown', 220, 200), pointer('lostpointercapture', 220, 200), pointer('pointerup', 100, 200)],
      [pointer('pointerdown', 220, 200), pointer('pointerdown', 200, 200, { pointerId: 2, isPrimary: false }), pointer('pointerup', 100, 200)],
      [pointer('pointerdown', 220, 200, { isPrimary: false }), pointer('pointerup', 100, 200, { isPrimary: false })],
    ]
    gestures.forEach((events, index) => {
      events.forEach(event => canvas.dispatchEvent(event))
      assert.equal(area.value, '1', `gesture ${index + 1} must leave the district unchanged`)
    })
    // Cancellation must not disable the next clean single-pointer gesture.
    canvas.dispatchEvent(pointer('pointerdown', 220, 200))
    canvas.dispatchEvent(pointer('pointerup', 100, 200))
    assert.equal(area.value, '2')
  })
})

test('expanded replay keeps horizontal map panning while district arrows remain available', () => {
  withBrigadeReplay(({ root, area, canvas, next, previous, settle }) => {
    change(area, 1)
    root.querySelector('[data-expand]')!.click()
    settle()
    canvas.dispatchEvent(pointer('pointerdown', 220, 200))
    canvas.dispatchEvent(pointer('pointerup', 100, 200))
    assert.equal(area.value, '1', 'expanded-map swipes must not change districts')
    assert.equal(next.hidden, false)
    next.click()
    assert.equal(area.value, '2')
    previous.click()
    assert.equal(area.value, '1')
    root.querySelector('[data-expand]')!.click()
    canvas.dispatchEvent(pointer('pointerdown', 220, 200))
    canvas.dispatchEvent(pointer('pointerup', 100, 200))
    assert.equal(area.value, '2', 'tactical swipes resume after closing expanded mode')
  })
})
