import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {syncCampaignCareer} from '../server/campaign-career.mjs'
import {careerRequest,mergeCareer,type CareerResponse} from '../src/game/campaign/career-merge'
import {campaignCareer} from '../src/game/campaign/catalog'
import {finishCampaignAttempt,readCampaign,resetCampaign,saveCampaign,startCampaignAttempt} from '../src/game/campaign/progress'

function fixture() {
  const sqlite=new DatabaseSync(':memory:')
  sqlite.exec(readFileSync('drizzle/0019_campaign_career.sql','utf8'))
  const prepare=(sql:string,values:unknown[]=[])=>({
    bind(...params:unknown[]){return prepare(sql,params)},
    async first(){return sqlite.prepare(sql).get(...values)},
    async run(){return {meta:{changes:sqlite.prepare(sql).run(...values).changes}}}
  })
  const db={prepare,async batch(stmts:ReturnType<typeof prepare>[]){sqlite.exec('BEGIN');try{
    for(const stmt of stmts)await stmt.run()
    sqlite.exec('COMMIT')
  }catch(e){sqlite.exec('ROLLBACK');throw e}}}
  const call=async(token:string,body:any)=>{
    const request=new Request('https://game.test/api/brigade/campaign-career?uid=victim',{method:'POST',
      headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
    const response=await handleBrigadeRequest(request,{DB:db},{campaignCareer:syncCampaignCareer,verifyPlayer:async (uid:string)=>({uid})})
    return {status:response.status,body:await response.json()}
  }
  return {sqlite,call}
}

test('a completed offline campaign attempt unlocks the same mission and award on another device through the authenticated route',async t=>{
  const {sqlite,call}=fixture();t.after(()=>sqlite.close())
  let device=new Map<string,string>()
  const installed=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>device.get(k)??null,setItem:(k:string,v:string)=>device.set(k,v)}})
  t.after(()=>{if(installed)Object.defineProperty(globalThis,'localStorage',installed);else Reflect.deleteProperty(globalThis,'localStorage')})
  const uid='career-player',firstDevice=device,secondDevice=new Map<string,string>()
  const sync=async()=>{
    const before=readCampaign(uid),sent=careerRequest(before,'kombat'),response=await call(uid,sent)
    assert.equal(response.status,200)
    saveCampaign(uid,mergeCareer(readCampaign(uid),sent,response.body as CareerResponse))
  }
  const attempt=startCampaignAttempt(uid)
  const result={attemptId:attempt.id,seed:attempt.seed,success:true,finishedAt:10,duration:9,losses:1,enemyLosses:3}
  assert.equal(finishCampaignAttempt(uid,{...result,attemptId:'TRAIN-bot-demo'}),null)
  finishCampaignAttempt(uid,result)
  const failed=startCampaignAttempt(uid,false,'01')
  finishCampaignAttempt(uid,{...result,attemptId:failed.id,seed:failed.seed,success:false,finishedAt:20})
  await sync();await sync()
  const [receipt]=sqlite.prepare('SELECT evidence FROM campaign_career_entries').all()
  assert.equal(JSON.parse(String(receipt.evidence)).attemptId,attempt.id)
  device=secondDevice
  await sync()
  assert.deepEqual(readCampaign(uid).completed,['01'])
  assert.equal(campaignCareer(readCampaign(uid).completed).awards.length,1)
  assert.equal(readCampaign(uid).lastResult,null,'remote progress does not fabricate a local match or report')
  const second=startCampaignAttempt(uid,false,'02')
  finishCampaignAttempt(uid,{...result,attemptId:second.id,seed:second.seed,finishedAt:30})
  await sync()
  device=firstDevice
  const localBattle=startCampaignAttempt(uid,false,'01')
  await sync()
  assert.deepEqual(readCampaign(uid).completed,['01','02'])
  assert.equal(readCampaign(uid).active?.id,localBattle.id)
  assert.equal((await call('other-player',careerRequest(readCampaign('other-player'),'kombat'))).body.completed.length,0)
  assert.deepEqual((await call(uid,{chapter:'company-memories',generation:'initial',missions:[]})).body.completed,[])

  device=secondDevice
  resetCampaign(uid)
  const reset=careerRequest(readCampaign(uid),'kombat')
  assert.equal((await call(uid,reset)).status,200) // server committed, first reply lost
  await sync()
  device=firstDevice;await sync();await sync()
  assert.deepEqual(readCampaign(uid).completed,[],'stale device cannot resurrect pre-restart medals')
  assert.equal(readCampaign(uid).lastResult?.attemptId,failed.id,'old local battle reports remain accessible')
  assert.equal(readCampaign(uid).active?.id,localBattle.id)
  const stale=finishCampaignAttempt(uid,{...result,attemptId:localBattle.id,seed:localBattle.seed,finishedAt:40})
  assert.equal(stale?.firstCompletion,false,'battle from an older generation keeps its report but does not re-award the mission')
  assert.deepEqual(readCampaign(uid).completed,[])
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM campaign_career_entries WHERE item<>'reset'").get()!.n,2)
})

test('invalid account, simulation fields and cross-chapter mission ids cannot write achievements',async t=>{
  const {sqlite,call}=fixture();t.after(()=>sqlite.close())
  const valid={chapter:'kombat',generation:'initial',missions:[{mission:'01'}]}
  assert.equal((await call('',valid)).status,401)
  for(const bad of [{...valid,uid:'another-player'},{...valid,mode:'training'},{...valid,missions:[{mission:'c01'}]},
    {...valid,missions:[{mission:'02',attemptId:'TRAIN-ACADEMY',seed:1,finishedAt:2}]},{...valid,missions:[null]}])
    assert.equal((await call('owner',bad)).status,400)
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM campaign_career_entries').get()!.n,0)
})

test('new progress and offline resets during a request survive its late acknowledgement',()=>{
  const base={revision:1 as const,completed:['01'],lastResult:null,active:null}
  const sent=careerRequest(base,'kombat')
  assert.deepEqual(mergeCareer({...base,completed:['01','02']},sent,{chapter:'kombat',generation:'initial',completed:['01']}).completed,['01','02'])
  const resets=['a'.repeat(32),'b'.repeat(32)]
  const resetState={...base,completed:[],cloud:{generation:'initial',pendingResets:resets}}
  assert.deepEqual(mergeCareer(resetState,sent,{chapter:'kombat',generation:'initial',completed:['01']}).completed,[])
  const sendReset=careerRequest(resetState,'kombat')
  assert.equal(sendReset.resetFrom,'initial')
  const next=mergeCareer(resetState,sendReset,{chapter:'kombat',generation:resets[0],completed:[]})
  assert.deepEqual(next.cloud?.pendingResets,[resets[1]])
  assert.equal(careerRequest(next,'kombat').resetFrom,resets[0])
})
