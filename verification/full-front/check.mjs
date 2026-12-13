import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const sha256 = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const fixture = read('fixture.json')
const before = read('before.json')
const after = read('after.json')
assert.equal(before.fixtureHash, sha256(fixture))
assert.equal(after.fixtureHash, before.fixtureHash)
assert.equal(after.sourceBranchHash, after.assignedBranchHash)
assert.deepEqual(before.sides.map(row => row.side), ['blue', 'red'])
assert.deepEqual(after.sides.map(row => row.side), ['blue', 'red'])
for (const [index, base] of before.sides.entries()) {
  const changed = after.sides[index]
  assert.equal(base.seed, changed.seed)
  assert.equal(base.initialDeploymentHash, changed.initialDeploymentHash)
  assert.deepEqual(base.mapIds, changed.mapIds)
  assert.equal(base.mapIds.length, 9)
  for (const row of [base, changed]) {
    assert.equal(row.allSectorsRecorded, true)
    assert.equal(row.terminal, true, 'An observation ceiling cannot establish a battle result')
    assert.ok(row.brigadeCommands > 0 && row.trace.orderedInRetainedTrace > 0)
  }
  assert.notEqual(base.orderHash, changed.orderHash, 'A different plan id alone is insufficient')
}
console.log('Both sides: identical initial deployments, four complete nine-sector battles, changed physical orders.')
