import test from 'node:test'
import assert from 'node:assert/strict'
// @ts-ignore build script without declarations
import {verifyAssetBudget,ASSET_BUDGET} from '../scripts/asset-budget.mjs'

test('shipped artwork stays within the 15 MB budget without C2PA metadata', () => {
  // Tests are bundled into a temporary directory and run from the project root.
  const result=verifyAssetBudget('src/assets')
  assert.deepEqual(result.failures,[])
  assert.ok(result.total<=ASSET_BUDGET.totalBytes)
})
