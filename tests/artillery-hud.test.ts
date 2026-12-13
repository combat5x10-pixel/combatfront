import assert from 'node:assert/strict'
import { test } from 'node:test'
import { artilleryLiveCount, updateArtilleryBadge, updateArtilleryHud } from '../src/ui/artilleryHud'
import { hideHud, showHud } from '../src/core/mechanics/mechanic1/hud'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { handleDrag, worldToGrid } from '../src/core/mechanics/mechanic1/input'
import { COMBAT_VIEW, fitCombatViewport } from '../src/engine/viewport'

class Element {
  id = ''; className = ''; textContent = ''; hidden = false
  dataset: Record<string, string> = {}
  style = { display: '', color: '' }
  attributes = new Map<string, string>()
  children: Element[] = []
  parent: Element | null = null
  classes = new Set<string>()
  classList = {
    add: (name: string) => { this.classes.add(name) },
    remove: (name: string) => { this.classes.delete(name) },
    contains: (name: string) => this.classes.has(name),
  }
  constructor(readonly tagName = 'div') {}
  setAttribute(name: string, value: string) { this.attributes.set(name, value) }
  toggleAttribute(name: string, force?: boolean) {
    const present = force ?? !this.attributes.has(name)
    if (present) this.attributes.set(name, '')
    else this.attributes.delete(name)
    return present
  }
  append(...children: Element[]) { for (const child of children) { child.parent = this; this.children.push(child) } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null }
  querySelectorAll() { return [] }
}

function screen() {
  const body = new Element('body'), top = new Element(), right = new Element(), panel = new Element()
  top.id = 'top-bar'; right.id = 'top-bar-right'; panel.id = 'troop-panel'; top.append(right); body.append(top, panel)
  for (const id of ['top-opp-troops', 'bottom-my-troops', 'opponent-status-name', 'opponent-status-dot', 'opponent-leave-btn']) {
    const el = new Element('span'); el.id = id; body.append(el)
  }
  const find = (node: Element, id: string): Element | null => node.id === id ? node : node.children.map(child => find(child, id)).find(Boolean) ?? null
  const previous = globalThis.document
  const document = { body, getElementById: (id: string) => find(body, id), createElement: (tag: string) => new Element(tag), querySelector: () => null }
  Object.assign(globalThis, { document })
  return { body, top, right, panel, find: (id: string) => find(body, id), restore: () => Object.assign(globalThis, { document: previous }) }
}

test('live artillery UI is one passive header count and removes the panel that covered the gun', () => {
  const ui = screen()
  try {
    const old = new Element('details'); old.id = 'artillery-live-metrics'; ui.panel.append(old)
    const state = initGameState('blue')
    state.stats.artillery!.blue.troopCasualties = 23
    state.stats.artillery!.blue.confirmedTroopCasualties = 7
    state.stats.artillery!.red.troopCasualties = 46
    updateArtilleryHud(state, 'blue')
    const badge = ui.find('artillery-kill-count')!
    assert.equal(badge.parent, ui.right, 'the badge must live in the header, outside the battlefield')
    assert.equal(badge.tagName, 'span', 'the metric must not be a button or expanding details control')
    assert.equal(badge.textContent, '23', 'show cumulative artillery result, matching the postbattle total')
    assert.equal(badge.attributes.get('aria-label'), 'Уничтожено нашей артиллерией: 23')
    assert.deepEqual(ui.panel.children, [], 'nothing added above the bottom controls can occlude row 20')
    updateArtilleryHud(state, 'red')
    assert.equal(ui.find('artillery-kill-count'), badge)
    assert.equal(badge.textContent, '46', 'the viewer side controls the result counter')
  } finally { ui.restore() }
})

test('HUD lifecycle removes stale panels and counts and starts the next battle at zero', () => {
  const ui = screen()
  try {
    const state = initGameState('blue'); state.stats.artillery!.blue.troopCasualties = 12
    showHud('blue', true, state)
    assert.equal(ui.find('artillery-kill-count')?.textContent, '12')
    hideHud()
    assert.equal(ui.find('artillery-kill-count'), null)
    assert.equal(ui.top.classList.contains('has-artillery-counter'), false)
    const old = new Element('details'); old.id = 'artillery-live-metrics'; ui.panel.append(old)
    showHud('red', false, initGameState('red'))
    assert.equal(ui.find('artillery-kill-count')?.textContent, '0')
    assert.equal(ui.find('artillery-live-metrics'), null)
  } finally { ui.restore() }
})

test('campaigns without artillery do not display the badge; armed missions retain it', () => {
  const ui = screen()
  try {
    const state = initGameState('blue')
    ui.body.classList.add('campaign-battle')
    updateArtilleryHud(state, 'blue')
    assert.equal(ui.find('artillery-kill-count'), null)
    ui.body.classList.add('campaign-artillery')
    updateArtilleryHud(state, 'blue')
    assert.equal(ui.find('artillery-kill-count')?.textContent, '0')
    ui.body.classList.remove('campaign-artillery')
    updateArtilleryHud(state, 'blue')
    assert.equal(ui.find('artillery-kill-count'), null)
  } finally { ui.restore() }
})

test('district badge displays an exact integer and tolerates unmeasured legacy state', () => {
  const state = initGameState('red'), badge = new Element('span')
  state.stats.artillery!.red.troopCasualties = 1234.2
  updateArtilleryBadge(badge as unknown as HTMLElement, state, 'red')
  assert.equal(badge.textContent, '1234')
  assert.equal(badge.dataset.wide, 'true')
  delete state.stats.artillery
  assert.equal(artilleryLiveCount(state, 'red'), 0)
})

test('rear-row artillery remains inside the mobile field and fires for either player side', () => {
  for (const side of ['blue', 'red'] as const) {
    const state = initGameState(side), art = side === 'blue' ? state.blueArt : state.redArt
    const target = (side === 'blue' ? state.redBases : state.blueBases)[0]
    const displayedRow = side === 'blue' ? art.y : 19 - art.y
    const x = (art.x + .5) * 54, y = COMBAT_VIEW.topHeight + (displayedRow + .5) * 54
    for (const [width, height] of [[375, 667], [390, 844], [320, 568]]) {
      const fit = fitCombatViewport(width, height)
      assert.ok(fit.top + y * fit.scale < fit.top + COMBAT_VIEW.height * fit.scale, 'gun is above the unchanged bottom control strip')
    }
    const origin = worldToGrid(x, y, COMBAT_VIEW.width, COMBAT_VIEW.height, side)
    assert.deepEqual(origin, { col: art.x, row: art.y })
    assert.equal(handleDrag(state, origin, { col: target.x, row: target.y })?.type, 'artillery')
    assert.equal(state.stats.artillery![side].shotsFired, 1)
  }
})
