import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSavedReport, savedReportRequest, savedReportText, savedReportTimestamp, savedReportTitle, SavedReportRequestError, type SavedReportRequest } from '../src/game/savedReportNavigation'

const request: SavedReportRequest = { reportId: 'br-2358822045-9-mvgbdl6l', reportSource: 'reports', ownerUid: 'owner-a' }
const isError = (reason: SavedReportRequestError['reason']) => (error: unknown) => error instanceof SavedReportRequestError && error.reason === reason

test('saved-report links require an explicit source and owner', () => {
  assert.deepEqual(savedReportRequest(request), request)
  assert.equal(savedReportRequest({ reportId: request.reportId }), null)
  assert.equal(savedReportRequest({ ...request, ownerUid: '' }), null)
  assert.equal(savedReportRequest({ ...request, reportSource: 'latest' }), null)
  assert.equal(savedReportRequest({ ...request, reportId: ' ' }), null)
})

test('evidence links preserve valid replay coordinates without weakening exact report identity', () => {
  assert.deepEqual(savedReportRequest({ ...request, replaySeconds: 125.5, replaySector: 4 }), { ...request, replaySeconds: 125.5, replaySector: 4 })
  assert.deepEqual(savedReportRequest({ ...request, replaySeconds: 0, replaySector: 0 }), { ...request, replaySeconds: 0, replaySector: 0 })
  for (const replaySeconds of [-1, NaN, Infinity, '10']) assert.deepEqual(savedReportRequest({ ...request, replaySeconds }), request)
  for (const replaySector of [-1, 9, 1.5, '4']) assert.deepEqual(savedReportRequest({ ...request, replaySector }), request)
  assert.equal(savedReportRequest({ ...request, replaySeconds: 10, reportSource: 'latest' }), null)
})

test('a saved-report link reads its exact collection and id, never a latest report', async () => {
  const calls: string[] = []
  const reader = {
    currentOwner: () => 'owner-a', isActive: () => true,
    reports: async (owner: string, id: string) => { calls.push(`reports:${owner}:${id}`); return { id, conclusion: 'saved' } },
    enemyReports: async (id: string) => { calls.push(`enemy-reports:${id}`); return { id, conclusion: 'training' } },
  }
  assert.equal((await resolveSavedReport(request, reader)).conclusion, 'saved')
  assert.equal((await resolveSavedReport({ ...request, reportSource: 'enemy-reports' }, reader)).conclusion, 'training')
  assert.deepEqual(calls, [`reports:owner-a:${request.reportId}`, `enemy-reports:${request.reportId}`])
})

test('missing or forbidden reports do not fall through to the other collection', async () => {
  for (const status of [404, 403, 401]) {
    let otherReads = 0
    const failure = Object.assign(new Error('Unavailable'), { status })
    await assert.rejects(resolveSavedReport(request, {
      currentOwner: () => 'owner-a', isActive: () => true,
      reports: async () => { throw failure },
      enemyReports: async id => { otherReads++; return { id } },
    }), error => error === failure)
    assert.equal(otherReads, 0)
  }
})

test('report reads reject another account before I/O and after an account switch', async () => {
  let owner = 'owner-b', reads = 0
  const reader = {
    currentOwner: () => owner, isActive: () => true,
    reports: async (_owner: string, id: string) => { reads++; owner = 'owner-b'; return { id } },
    enemyReports: async (id: string) => ({ id }),
  }
  await assert.rejects(resolveSavedReport(request, reader), isError('owner'))
  assert.equal(reads, 0)
  owner = 'owner-a'
  await assert.rejects(resolveSavedReport(request, reader), isError('owner'))
  assert.equal(reads, 1)
})

test('leaving or retrying a screen makes its late report response unusable', async () => {
  let active = true
  let finish: ((value: { id: string }) => void) | undefined
  const promise = resolveSavedReport(request, {
    currentOwner: () => 'owner-a', isActive: () => active,
    reports: () => new Promise(resolve => { finish = resolve }),
    enemyReports: async id => ({ id }),
  })
  active = false
  finish!({ id: request.reportId })
  await assert.rejects(promise, isError('stale'))
})

test('a mismatched saved result cannot silently open another battle', async () => {
  await assert.rejects(resolveSavedReport(request, {
    currentOwner: () => 'owner-a', isActive: () => true,
    reports: async () => ({ id: 'different-report' }),
    enemyReports: async id => ({ id }),
  }), isError('mismatch'))
})

test('report names and prose hide technical keys without manufacturing dates', () => {
  const report = { id: request.reportId, title: request.reportId, count: 9 }
  assert.equal(savedReportTitle(report), 'Бой комбрига')
  assert.equal(savedReportTitle({ ...report, title: 'ПОРАЖЕНИЕ' }), 'Бой комбрига')
  assert.equal(savedReportTitle({ ...report, title: 'ПОРАЖЕНИЕ' }, ['Северный карьер', 'Озеро и лесной пояс', 'Крайний южный рубеж']), 'Фронт: Северный карьер — Крайний южный рубеж')
  assert.equal(savedReportTitle({ ...report, title: '', count: 1 }, ['Шахтная окраина']), 'Шахтная окраина')
  assert.equal(savedReportTitle({ ...report, title: 'Шахтная окраина · Победа игрока', count: 1 }), 'Шахтная окраина · Победа игрока')
  assert.equal(savedReportTimestamp(report), null)
  assert.equal(savedReportTimestamp({ ...report, finishedAt: 0 }), null)
  assert.equal(savedReportTimestamp({ ...report, finishedAt: NaN }), null)
  const actualTime = Date.UTC(2026, 9, 20, 9, 38)
  assert.equal(savedReportTimestamp({ ...report, battle: { id: report.id, finishedAt: actualTime } }), actualTime)
  assert.equal(savedReportText(`Материалы боя ${report.id} сохранены.`, report), 'Материалы боя «Бой комбрига» сохранены.')
  assert.doesNotMatch(savedReportText('Бой TRAIN-3bdeab6e-51b9-451a-9f82-97c8ba0c7ec5 завершён.', report), /TRAIN-|3bdeab6e/)
})
