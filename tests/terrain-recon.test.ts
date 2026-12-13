import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { mechanic1 } from '../src/core/mechanics/mechanic1'
import type { Column, GameState, Outpost, Side } from '../src/core/mechanics/mechanic1/game-types'
import {
  collectTerrainReports,
  createTerrainReconSession,
  formatTerrainReport,
  restoreTerrainReconSession,
  serializeTerrainReconSession,
} from '../src/game/terrainRecon'

function state(mapId: 'flat-v1' | 'valley-v1' = 'valley-v1'): GameState {
  return mechanic1.init('blue', { match: createMatchConfig(mapId, 'blue', 8181) })
}

function column(overrides: Partial<Column> = {}): Column {
  return {
    id: 'blue:column:1', side: 'blue', x: 4, y: 10, tx: 4, ty: 8, troops: 25,
    arrived: false, path: [{ col: 4, row: 12 }, { col: 4, row: 11 }, { col: 4, row: 10 }],
    pathIndex: 2, terrainExposure: 1, connected: true, engagement: null,
    disengagingFromContactIds: [], ...overrides,
  }
}

function outpost(overrides: Partial<Outpost> = {}): Outpost {
  return {
    id: 'blue:column:1:outpost', side: 'blue', x: 4, y: 10, troops: 25,
    level: 2, range: 2, size: 2, ready: true, buildTimer: 0, buildDuration: 0,
    connected: true, withdrawalLocked: false, ...overrides,
  }
}

test('valley entry produces one NATO-callsign report per cell', () => {
  const game = state()
  game.columns.push(column())
  const session = createTerrainReconSession()
  const first = collectTerrainReports(game, 'blue', session)
  assert.equal(first.length, 1)
  assert.equal(first[0].callsign, 'АЛЬФА')
  assert.match(first[0].text, /АЛЬФА · КВ\. 05–11/)
  assert.match(first[0].text, /ход \d+%/)
  assert.deepEqual(collectTerrainReports(game, 'blue', session), [])
})

test('red reports use the rotated row reference but preserve the column', () => {
  const text = formatTerrainReport('valley-v1', 'red', 'БРАВО', 4, 10)
  assert.match(text, /КВ\. 05–10/)
})

test('disconnected reconnaissance is delivered after the same group restores connection', () => {
  const game = state()
  const scout = column({ connected: false })
  game.columns.push(scout)
  const session = createTerrainReconSession()
  assert.deepEqual(collectTerrainReports(game, 'blue', session), [])
  scout.x = 5
  scout.connected = true
  const delivered = collectTerrainReports(game, 'blue', session)
  assert.equal(delivered.length, 2)
  assert.deepEqual(delivered.map(report => [report.col, report.row]), [[4, 10], [5, 10]])
  assert.ok(delivered.every(report => report.callsign === 'АЛЬФА'))
})

test('pending reconnaissance survives column conversion into an outpost', () => {
  const game = state()
  game.columns.push(column({ connected: false }))
  const session = createTerrainReconSession()
  assert.deepEqual(collectTerrainReports(game, 'blue', session), [])
  game.columns = []
  game.outposts.push(outpost({ connected: true }))
  const delivered = collectTerrainReports(game, 'blue', session)
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0].reporterId, 'blue:column:1')
})

test('enemy and unfinished positions do not send reports', () => {
  const game = state()
  game.columns.push(column({ id: 'red:column:1', side: 'red' }))
  game.outposts.push(outpost({ id: 'blue:unfinished', ready: false }))
  assert.deepEqual(collectTerrainReports(game, 'blue', createTerrainReconSession()), [])
})

test('flat map stays quiet because its properties are known from briefing', () => {
  const game = state('flat-v1')
  game.columns.push(column())
  assert.deepEqual(collectTerrainReports(game, 'blue', createTerrainReconSession()), [])
})

test('callsigns remain stable while new reporters advance in NATO order', () => {
  const game = state()
  game.columns.push(
    column({ id: 'blue:column:1', x: 3 }),
    column({ id: 'blue:column:2', x: 7 }),
  )
  const reports = collectTerrainReports(game, 'blue', createTerrainReconSession())
  assert.deepEqual(reports.map(report => report.callsign), ['АЛЬФА', 'БРАВО'])
})

test('reconnaissance state survives an application restart without duplicate reports', () => {
  const game = state()
  game.columns.push(column())
  const initial = createTerrainReconSession()
  assert.equal(collectTerrainReports(game, 'blue', initial).length, 1)
  const restored = restoreTerrainReconSession(JSON.parse(JSON.stringify(
    serializeTerrainReconSession(initial),
  )))
  assert.deepEqual(collectTerrainReports(game, 'blue', restored), [])
  assert.equal(restored.callsigns.get('blue:column:1'), 'АЛЬФА')
})
