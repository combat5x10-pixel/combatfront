import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

type RuleNode = Record<string, unknown>

function node(value: unknown): RuleNode {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value))
  return value as RuleNode
}

function expression(value: unknown): string {
  assert.equal(typeof value, 'string')
  return value as string
}

const database = JSON.parse(readFileSync('database.rules.json', 'utf8')) as { rules: RuleNode }
const rules = node(database.rules)
const rooms = node(rules.rooms)
const room = node(rooms.$roomId)

test('Realtime Database defaults deny access and the lobby read requires the waiting-room query', () => {
  assert.equal(rules['.read'], false)
  assert.equal(rules['.write'], false)
  assert.match(expression(rooms['.read']), /auth != null/)
  assert.match(expression(rooms['.read']), /query\.orderByChild == 'status'/)
  assert.match(expression(rooms['.read']), /query\.equalTo == 'waiting'/)
  assert.match(expression(room['.read']), /!data\.exists\(\)/)
  assert.match(expression(room['.read']), /players\/blue\/uid/)
  assert.match(expression(room['.read']), /players\/red\/uid/)
})

test('room-level writes cannot grant arbitrary active-room mutation', () => {
  const roomWrite = expression(room['.write'])
  assert.match(roomWrite, /!data\.exists\(\).*status.*waiting/)
  assert.match(roomWrite, /data\.child\('status'\)\.val\(\) == 'waiting'.*newData\.child\('status'\)\.val\(\) == 'playing'/)
  assert.doesNotMatch(roomWrite, /data\.child\('status'\)\.val\(\) == 'playing'.*newData\.child\('status'\)\.val\(\) == 'playing'/)

  for (const side of ['blue', 'red']) {
    const presenceWrite = expression(node(node(room.players)[side])['.write'])
    assert.match(presenceWrite, /data\.child\('uid'\)\.val\(\) == auth\.uid/)
    assert.match(presenceWrite, /newData\.child\('uid'\)\.val\(\) == auth\.uid/)
    assert.match(presenceWrite, /child\('status'\)\.val\(\) == 'playing'/)
  }
})

test('commands and results are participant-scoped while checkpoint and canonical replay writes are host-only', () => {
  const moveWrite = expression(node(node(room.moves).$moveId)['.write'])
  assert.match(moveWrite, /players\/blue\/uid/)
  assert.match(moveWrite, /players\/red\/uid/)
  assert.match(moveWrite, /newData\.child\('side'\)/)

  const checkpointWrite = expression(node(room.sync)['.write'])
  assert.match(checkpointWrite, /config\/hostSide/)

  const resultWrite = expression(node(room.result)['.write'])
  const replayWrite = expression(node(room.replay)['.write'])
  const replayRecovery = node(room.replay).recoveredFromSeconds
  assert.match(resultWrite, /config\/hostSide/)
  assert.match(resultWrite, /reason'\)\.val\(\) == 'abandoned'/)
  assert.match(resultWrite, /players\/blue\/uid.*winner'\)\.val\(\) == 'red'/)
  assert.match(resultWrite, /players\/red\/uid.*winner'\)\.val\(\) == 'blue'/)
  assert.match(
    replayWrite,
    /config\/hostSide.*'blue'.*players\/blue\/uid.*config\/hostSide.*'red'.*players\/red\/uid/,
  )
  assert.doesNotMatch(replayWrite, /newData\.child\('authoritative'\)/)
  assert.match(expression(node(replayRecovery)['.validate']), /durationSeconds/)

  const onlineChunkWrite = expression(
    node(node(node(room.replayChunks).$generationId).$chunkId)['.write'],
  )
  assert.match(
    onlineChunkWrite,
    /config\/hostSide.*'blue'.*players\/blue\/uid.*config\/hostSide.*'red'.*players\/red\/uid/,
  )
})

test('profiles and training data are isolated to their owning uid with closed record schemas', () => {
  const profile = node(node(rules.profiles).$uid)
  assert.equal(expression(profile['.read']), 'auth != null && auth.uid == $uid')
  assert.match(expression(profile['.write']), /auth\.uid == \$uid/)
  assert.match(expression(profile['.write']), /newData\.exists\(\)/)
  assert.equal(node(profile.$other)['.validate'],false)

  const journal = node(node(rules.trainingJournal).$uid)
  const trainingReplays = node(node(rules.trainingReplays).$uid)
  const trainingChunks = node(node(rules.trainingReplayChunks).$uid)
  assert.match(expression(journal['.read']), /auth\.uid == \$uid/)
  assert.match(expression(trainingReplays['.read']), /auth\.uid == \$uid/)
  assert.match(expression(trainingChunks['.read']), /auth\.uid == \$uid/)

  assert.equal(node(node(journal.$trainingId).$other)['.validate'],false)
  assert.equal(node(node(trainingReplays.$trainingId).$other)['.validate'],false)
  const ownerChunkWrite = expression(
    node(node(node(trainingChunks.$trainingId).$generationId).$chunkId)['.write'],
  )
  assert.match(ownerChunkWrite, /auth\.uid == \$uid/)
})

test('rules avoid object-sentinel equality checks for room joins and checkpoints', () => {
  const source = JSON.stringify(rules)
  assert.doesNotMatch(source, /newData\.child\('config'\)\.val\(\) == data\.child\('config'\)\.val\(\)/)
  assert.doesNotMatch(source, /newData\.child\('players'\)\.val\(\) == data\.child\('players'\)\.val\(\)/)
  assert.doesNotMatch(source, /newData\.child\('state\/match'\)\.val\(\)/)
})
