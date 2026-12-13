import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {assertStagingOrigin,Samples,evaluateSlo,boundedMap} from '../scripts/capacity/support.mjs'

test('capacity HTTP guard rejects production, credentials, lookalike domains and unsafe URL forms',()=>{
 assert.equal(assertStagingOrigin('https://kombat-capacity-v193-dec07.nickolafeldman.chatgpt.site'),'https://kombat-capacity-v193-dec07.nickolafeldman.chatgpt.site')
 for(const value of['https://combatfront.com','https://combat-sector-5x10-test.nickolafeldman.chatgpt.site','https://kombat-capacity-v193.evil.test','http://kombat-capacity-v193.nickolafeldman.chatgpt.site','https://secret@kombat-capacity-v193.nickolafeldman.chatgpt.site','https://kombat-capacity-v193.nickolafeldman.chatgpt.site/?key=secret'])assert.throws(()=>assertStagingOrigin(value))
})
test('soak samples have bounded memory with exact totals and honest approximate percentiles',()=>{
 const s=new Samples(128);for(let n=1;n<=100000;n++)s.push(n)
 assert.equal(s.values.length,128);assert.equal(s.summary().samples,100000);assert.equal(s.summary().mean,50000.5);assert.equal(s.summary().max,100000);assert.equal(s.summary().approximate,true)
 assert.equal(new Samples().summary().p95,null)
})
const result=()=>({config:{transport:'http'},load:{started:100,failed:0,stopReason:'duration-complete'},timing:{handlerOrHttpMs:{p95:100},serverMs:{p95:20},schedulerLagMs:{p95:5}},scheduling:{poll:{due:100,skipped:0}},correctness:{submitted:3,delivered:3,errors:[]}})
test('zero HTTP errors cannot conceal skipped cadence, missing timing, lost commands or early stop',()=>{
 const good=result();assert.equal(evaluateSlo(good).passed,true)
 const slow=result();slow.scheduling.poll.skipped=50;assert.ok(evaluateSlo(slow).failures.includes('skippedRate'))
 const lost=result();lost.correctness.delivered=2;assert.ok(evaluateSlo(lost).failures.includes('deliveryRate'))
 const noTiming=result();noTiming.timing.serverMs.p95=null;assert.ok(evaluateSlo(noTiming).failures.includes('missingServerTiming'))
 const stopped=result();stopped.load.stopReason='operator-stop';assert.ok(evaluateSlo(stopped).failures.includes('earlyStop'))
})
test('bounded setup respects concurrency and drains in-flight work after a failure',async()=>{
 let active=0,maximum=0,finished=0
 await assert.rejects(boundedMap([0,1,2,3,4],2,async(n:number)=>{active++;maximum=Math.max(maximum,active);try{await new Promise(r=>setTimeout(r,n===0?2:10));if(n===0)throw Error('setup failed');finished++}finally{active--}}),/setup failed/)
 assert.equal(maximum,2);assert.equal(active,0);assert.equal(finished,1)
})
test('matrix stops escalation after failed SLO and resumes completed comparisons without rerunning',()=>{
 const dir=mkdtempSync(join(tmpdir(),'capacity-matrix-'))
 try{
  const runner=join(dir,'fake.mjs'),profiles=join(dir,'profiles.json'),plan=join(dir,'plan.json'),out=join(dir,'out'),calls=join(dir,'calls')
  writeFileSync(runner,`import{writeFileSync,appendFileSync}from'node:fs';const f=Object.fromEntries(process.argv.slice(2).map(s=>s.slice(2).split('=')));appendFileSync(${JSON.stringify(calls)},f.targetLabel+'\\n');writeFileSync(f.out,JSON.stringify({slo:{passed:false,actual:{httpP95Ms:5,serverP95Ms:1,skippedRate:.5}},load:{players:2},correctness:{submitted:1,delivered:1}}));process.exitCode=3;`)
  writeFileSync(profiles,JSON.stringify({baseline:{runner,sourceHash:'baseline',transport:'direct'},candidate:{runner,sourceHash:'candidate',transport:'direct'}}))
  writeFileSync(plan,JSON.stringify([{id:'first',rooms:1,players:2,seconds:1,maxRps:5},{id:'must-not-run',rooms:10,players:2,seconds:1,maxRps:50}]))
  const cli=['scripts/capacity/matrix.mjs','--profiles='+profiles,'--planFile='+plan,'--out='+out]
  const first=spawnSync(process.execPath,cli,{encoding:'utf8'});assert.equal(first.status,3,first.stderr)
  assert.equal(readFileSync(calls,'utf8'),'baseline\ncandidate\n')
  const resumed=spawnSync(process.execPath,[...cli,'--resume=true'],{encoding:'utf8'});assert.equal(resumed.status,3);assert.equal(readFileSync(calls,'utf8'),'baseline\ncandidate\n')
 }finally{rmSync(dir,{recursive:true,force:true})}
})
