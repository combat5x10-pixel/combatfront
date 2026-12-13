import test from 'node:test'
import assert from 'node:assert/strict'
import {comparePerformance,comparePolicyPerformance} from '../scripts/performance-budget.mjs'
const row={name:'control',sha256:'deterministic',ticks:1800,meanMs:10,p95Ms:20,serializeMs:30,bytes:5000}
test('performance gate tolerates measured small noise and detects regressions',()=>{
 assert.deepEqual(comparePerformance([row],[{...row,meanMs:11,p95Ms:22,serializeMs:34}]),[])
 assert.match(comparePerformance([row],[{...row,p95Ms:35}]).join(','),/p95Ms/)
 assert.match(comparePerformance([row],[{...row,serializeMs:60}]).join(','),/serializeMs/)
})
test('performance gate refuses changed simulation, growing saves or missing data',()=>{
 assert.match(comparePerformance([row],[{...row,sha256:'other'}]).join(','),/simulation/)
 assert.match(comparePerformance([row],[{...row,bytes:5001}]).join(','),/grew/)
 assert.match(comparePerformance([row],[]).join(','),/missing/)
 assert.match(comparePerformance([row],[{...row,meanMs:NaN}]).join(','),/meanMs/)
 assert.ok(comparePerformance([],[]).length)
})

import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
test('build gate reads actual packed-Worker format and rejects media in shell',()=>{
 const directory=mkdtempSync(join(tmpdir(),'combat-build-gate-'))
 try{
  mkdirSync(join(directory,'server/assets'),{recursive:true})
  const paths=['/index.html','/assets/index-test.js',...['GameScene','BrigadeScene','AcademyScene','ReplayScene'].map(name=>`/assets/${name}-test.js`),'/sw.js','/assets/map.webp']
  const manifest=paths.filter(path=>path!=='/sw.js'&&path!=='/assets/map.webp')
  const write=(includeMedia:boolean)=>{
   paths.forEach((path,index)=>{
    const value=path==='/index.html'?'<script src="/assets/index-test.js"></script>':path==='/sw.js'?'const PRECACHE = '+JSON.stringify(includeMedia?[...manifest,'/assets/map.webp']:manifest)+' // __COMBAT_PRECACHE__':'export default 1'
    writeFileSync(join(directory,`server/assets/asset-${index}.js`),'export default '+JSON.stringify({body:Buffer.from(value).toString('base64'),type:'text/plain'})+';\n')
   })
   writeFileSync(join(directory,'server/index.js'),'const FILES = {'+paths.map((path,index)=>JSON.stringify(path)+':()=>import("./assets/asset-'+index+'.js")').join(',')+'};\nfunction decodeBase64() {}')
  }
  const run=()=>spawnSync(process.execPath,[resolve('scripts/verify-performance-build.mjs'),'--dist='+directory],{encoding:'utf8'})
  write(false);const passing=run();assert.equal(passing.status,0,passing.stderr);assert.deepEqual(JSON.parse(passing.stdout).failures,[])
  write(true);const failed=run();assert.equal(failed.status,1);assert.match(failed.stdout,/media blocks shell/)
 }finally{rmSync(directory,{recursive:true,force:true})}
})

test('new policy cost gate is separate from unchanged historical simulation gate',()=>{
 const old={...row,sha256:'a'.repeat(64)},next={...row,sha256:'b'.repeat(64),bytes:row.bytes+30}
 assert.deepEqual(comparePolicyPerformance([old],[next]),[])
 assert.match(comparePerformance([old],[next]).join(','),/simulation or replay changed/)
 assert.match(comparePolicyPerformance([old],[{...next,ticks:1700}]).join(','),/incomplete/)
 assert.deepEqual(comparePolicyPerformance([old],[{...next,ticks:1700,terminal:true}]),[])
 assert.match(comparePolicyPerformance([old],[{...next,p95Ms:35}]).join(','),/p95Ms/)
 assert.match(comparePolicyPerformance([old],[{...next,bytes:row.bytes*2}]).join(','),/growth budget/)
 assert.match(comparePolicyPerformance([old],[{...next,sha256:''}]).join(','),/hash missing/)
 assert.match(comparePolicyPerformance([old],[]).join(','),/missing/)
})

test('checkpoint guard includes collection cost and rejects absent or invalid measurements',()=>{
 const baseline={...row,sha256:'a'.repeat(64),checkpointMs:40}
 for(const compare of [comparePerformance,comparePolicyPerformance]){
  assert.deepEqual(compare([baseline],[{...baseline,checkpointMs:54}]),[])
  assert.match(compare([baseline],[{...baseline,serializeMs:1,checkpointMs:55}]).join(','),/checkpointMs/)
  const {checkpointMs,...missing}=baseline
  assert.match(compare([baseline],[missing]).join(','),/checkpointMs/)
  assert.match(compare([missing],[baseline]).join(','),/checkpointMs/)
  assert.match(compare([baseline],[{...baseline,checkpointMs:NaN}]).join(','),/checkpointMs/)
  assert.match(compare([{...baseline,checkpointMs:NaN}],[baseline]).join(','),/checkpointMs/)
  assert.deepEqual(compare([missing],[missing]),[])
 }
})
