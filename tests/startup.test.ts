import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runStartup } from '../src/ui/startup'

class Element extends EventTarget {
  style = { display: '' }
  dataset: Record<string, string> = {}
  textContent = ''
  disabled = false
}

function screen() {
  const gate = new Element(), button = new Element(), status = new Element()
  let reloads = 0
  const elements = { 'auth-gate': gate, 'auth-google-btn': button, 'auth-status': status }
  const oldDocument = globalThis.document, oldWindow = globalThis.window
  Object.assign(globalThis, {
    document: { getElementById: (id: keyof typeof elements) => elements[id] },
    window: { setTimeout, clearTimeout, location: { reload: () => { reloads++ } } },
  })
  return { gate, button, status, reloads: () => reloads,
    restore: () => Object.assign(globalThis, { document: oldDocument, window: oldWindow }) }
}

test('account screen stays visible until the first game scene finishes mounting', async () => {
  const ui = screen()
  try {
    let mounted!: () => void
    const startup = runStartup(() => new Promise<void>(resolve => { mounted = resolve }))
    assert.equal(ui.gate.style.display, 'flex')
    assert.equal(ui.button.disabled, true)
    mounted()
    await startup
    assert.equal(ui.gate.style.display, 'none')
  } finally { ui.restore() }
})

test('a renderer or lobby exception leaves a visible, working retry instead of a blank screen', async () => {
  const ui = screen()
  try {
    await runStartup(() => Promise.reject(new Error('renderer init failed')))
    assert.equal(ui.gate.style.display, 'flex')
    assert.equal(ui.status.dataset.state, 'error')
    assert.equal(ui.button.disabled, false)
    ui.button.dispatchEvent(new Event('click'))
    assert.equal(ui.reloads(), 1)
  } finally { ui.restore() }
})

test('slow startup offers recovery and still opens the game when the original load completes', async () => {
  const ui = screen()
  try {
    let mounted!: () => void
    const startup = runStartup(() => new Promise<void>(resolve => { mounted = resolve }), 1)
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(ui.gate.style.display, 'flex')
    assert.equal(ui.status.dataset.state, 'error')
    assert.equal(ui.button.disabled, false)
    mounted()
    await startup
    assert.equal(ui.gate.style.display, 'none')
    ui.button.dispatchEvent(new Event('click'))
    assert.equal(ui.reloads(), 0)
  } finally { ui.restore() }
})
