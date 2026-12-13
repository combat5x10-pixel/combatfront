import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire as createTestRequire } from 'node:module'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { observeRegistryRead } from '../src/game/registryLoading'

// Exercise the real scene with isolated storage/auth/UI adapters. In particular,
// a fresh domain has no local tape even when the account has saved reports.
const ts = createTestRequire(import.meta.url)(resolve('node_modules/typescript/lib/typescript.js'))
const sceneCode = ts.transpileModule(readFileSync('src/scenes/BattleRegistryScene.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const report = { id: 'front-1', title: 'ПОБЕДА', count: 3, side: 'blue', finishedAt: 1234, durationSeconds: 60 }

async function registry(records: unknown[], loadArchive: (owner: string, id: string) => Promise<unknown>) {
  const auth = { currentUser: { uid: 'owner-a' } as { uid: string } | null }
  const navigations: unknown[][] = [], opened: unknown[][] = [], catalogOwners: string[] = []
  let html = '', buttons: { dataset: { brigadeReview: string }; disabled: boolean; textContent: string; click(): Promise<void> }[] = []
  const modules: Record<string, unknown> = {
    '../game/brigade/archive': { loadBrigadeArchive: loadArchive },
    '../game/brigade/report-access': { availableStaffReports: async (owner: string) => { catalogOwners.push(owner); return records } },
    '../ui/brigadeDebrief': { openBrigadeDebrief: (...args: unknown[]) => { opened.push(args); return () => {} } },
    '@core/training': { getTrainingLevel: () => ({ label: '' }) },
    '../firebase/battles': { getCombatProfile: async () => ({ displayName: 'Комбриг' }), battleRecords: () => [], reconcileBattleReplayAvailability: async (value: unknown) => value },
    '../firebase/training': { getTrainingRecords: async () => [] },
    '@core/maps/catalog': { getMapDefinition: () => ({}) },
    '../firebase/config': { auth },
    '../ui/nickname': { readStoredNickname: () => 'Комбриг' },
    '../ui/commandContacts': { mountCommandMessenger() {}, institutionEntryMarkup: () => '', bindInstitutionEntries() {} },
    '../game/registryLoading': { observeRegistryRead },
    '../game/battleVerdicts': { readBattleVerdicts: async () => new Map(), advanceBattleVerdict: async () => ({}), verdictNote: () => '', verdictPending: () => false },
    '../ui/commandUi': {
      commandHeader: () => '', escapeHtml: (value: string) => String(value), formatBattleDate: String,
      formatDuration: String, pluralRu: () => 'записей', hideCommandScreen() {},
      showCommandScreen(markup: string) {
        html = markup
        buttons = [...markup.matchAll(/data-brigade-review="([^"]+)"/g)].map(match => {
          const button = { dataset: { brigadeReview: match[1] }, disabled: false, textContent: '', click: async () => {},
            addEventListener(_name: string, handler: () => Promise<void>) { button.click = handler } }
          return button
        })
        return { querySelectorAll: (selector: string) => selector === '[data-brigade-review]' ? buttons : [], querySelector: () => null }
      },
    },
  }
  const exports: Record<string, any> = {}
  runInNewContext(sceneCode, {
    exports, require: (id: string) => { assert.ok(id in modules, `Unexpected scene import: ${id}`); return modules[id] },
    AbortController, console, document: { body: { classList: { add() {}, remove() {} } }, querySelector: () => null },
  })
  const scene = new exports.BattleRegistryScene()
  await scene.mount({ app: { resizeViewport() {}, showDom() {} }, manager: { goTo: async (...args: unknown[]) => { navigations.push(JSON.parse(JSON.stringify(args))) } } }, { mode: 'brigade' })
  await new Promise(resolve => setImmediate(resolve))
  return { scene, auth, navigations, opened, catalogOwners, html: () => html, button: () => buttons[0] }
}

test('a fresh origin lists account fronts and opens the exact saved report without inventing losses or tape availability', async t => {
  const reads: string[][] = []
  const r = await registry([report], async (owner, id) => { reads.push([owner, id]); return null })
  t.after(() => r.scene.unmount())
  assert.deepEqual(r.catalogOwners, ['owner-a'])
  assert.match(r.html(), /ПОБЕДА/)
  assert.match(r.html(), /Комбриг · 3 РО/)
  assert.doesNotMatch(r.html(), /NaN|Осталось в районах|Потери|Разбор и повтор/)
  await r.button().click()
  assert.deepEqual(reads, [['owner-a', 'front-1']])
  assert.deepEqual(r.navigations, [['report', { reportId: 'front-1', reportSource: 'reports', ownerUid: 'owner-a' }]])
  assert.equal(r.opened.length, 0)
})

test('an unavailable device archive still permits opening the saved account report', async t => {
  const r = await registry([report], async () => { throw new Error('IndexedDB unavailable') })
  t.after(() => r.scene.unmount())
  await r.button().click()
  assert.equal(r.navigations.length, 1)
  assert.equal(r.button().disabled, false)
})

test('existing local fronts retain their casualty totals and direct replay modal', async t => {
  const recording = { archiveId: report.id }
  const local = { ...report, ownerId: 'owner-a', live: 82, casualties: 18, recording }
  const r = await registry([local], async () => local)
  t.after(() => r.scene.unmount())
  assert.match(r.html(), /<strong>82<\/strong><span>Осталось в районах/)
  assert.match(r.html(), /<strong>18<\/strong><span>Потери/)
  await r.button().click()
  assert.equal(r.opened[0][0], recording)
  assert.equal(r.opened[0][1], 'blue')
  assert.equal((r.opened[0][2] as { exitLabel: string }).exitLabel, 'К реестру')
  assert.equal(r.navigations.length, 0)
})

test('a delayed local read cannot navigate after account change or leaving the registry', async () => {
  for (const change of ['owner', 'unmount']) {
    let finish!: (value: unknown) => void
    const r = await registry([report], () => new Promise(resolve => { finish = resolve }))
    const opening = r.button().click()
    if (change === 'owner') r.auth.currentUser = { uid: 'owner-b' }
    else r.scene.unmount()
    finish(null)
    await opening
    assert.equal(r.navigations.length, 0)
    assert.equal(r.opened.length, 0)
    if (change === 'owner') r.scene.unmount()
  }
})
