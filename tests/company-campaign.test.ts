import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COMPANY_IDS, COMPANY_OPERATIONS } from '../src/game/campaign/company'
import { ALL_MISSION_IDS, MISSION_IDS, MISSIONS, chapterFor, missionUnlocked, nextMission } from '../src/game/campaign/catalog'
import { createMatchConfig } from '../src/core/match'
import { createCampaignMechanic } from '../src/game/campaign/mechanic'
import { createScenario, validScenarioSnapshot, updateScenario } from '../src/game/campaign/scenarios'
import { createGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import { startCampaignAttempt, finishCampaignAttempt, readCampaign, resetCampaign } from '../src/game/campaign/progress'
import { playCompany } from './company-player'
import { companyCheckpointRuntime } from '../src/game/campaign/checkpoint'
import { companyReleased, companyTroopEvent, updateCompany, validCompanyState } from '../src/game/campaign/companyLogic'
import { isGroundPositionInContact } from '../src/core/mechanics/mechanic1/update'
import { knownForce } from '../src/core/mechanics/mechanic1/terrain-experiment'
const memory=new Map<string,string>()
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>memory.set(k,v),removeItem:(k:string)=>memory.delete(k)},configurable:true})
test('two ten-mission chapters have independent identity and unlock chains',()=>{
 assert.equal(MISSION_IDS.length,10);assert.equal(COMPANY_IDS.length,10);assert.equal(ALL_MISSION_IDS.length,20)
 assert.equal(chapterFor('c01'),'company-memories');assert.ok(missionUnlocked('c01',[]));assert.equal(missionUnlocked('c02',['01']),false)
 assert.equal(nextMission(['c01'],'company-memories'),'c02')
 const original=startCampaignAttempt('isolation',false,'01'),company=startCampaignAttempt('isolation',false,'c01')
 assert.equal(readCampaign('isolation').active?.id,original.id);assert.equal(readCampaign('isolation','company-memories').active?.id,company.id)
 assert.ok(finishCampaignAttempt('isolation',{mission:'c01',attemptId:company.id,seed:company.seed,success:true,duration:100,losses:1,enemyLosses:4,finishedAt:Date.now()}))
 assert.deepEqual(readCampaign('isolation').completed,[]);assert.deepEqual(readCampaign('isolation','company-memories').completed,['c01'])
 resetCampaign('isolation','company-memories');assert.equal(readCampaign('isolation').active?.id,original.id)
})
for(const id of COMPANY_IDS)test(`${id}: authored objectives and resumable native state`,()=>{
 const mech=createCampaignMechanic(id),s=mech.init('blue',{match:createMatchConfig(MISSIONS[id].mapId,'blue',60)}),r=createScenario(s,id,60)
 assert.ok(validScenarioSnapshot(r,id,60,createGameSnapshot(s)))
 const clone=mech.init('blue',{match:s.match});assert.ok(mech.hydrateSnapshot(clone,createGameSnapshot(s),'blue'));assert.deepEqual(createScenario(clone,id,60,structuredClone(r)),r)
 assert.ok(COMPANY_OPERATIONS[id].stages.length>=4)
 for(let i=0;i<300;i++){mech.update(s,.05);updateScenario(s,r)}assert.notEqual(r.phase,'complete')
})
for(const id of COMPANY_IDS)for(const seed of [60,61,62])test(`${id}/${seed}: complete all stages through ordinary player orders`,()=>{
 const result=playCompany(id,seed)
 assert.equal(result.phase,'complete',JSON.stringify(result))
 assert.equal(result.completedStages.length,COMPANY_OPERATIONS[id].stages.length)
})
for(const id of COMPANY_IDS)test(`${id}: restored stage boundaries remain playable`,()=>{
 const result=playCompany(id,60,1100,true)
 assert.equal(result.phase,'complete',JSON.stringify(result))
})
test('checkpoint is bound to the attempt, seed and valid native snapshot',()=>{
 const attempt=startCampaignAttempt('checkpoint',false,'c01'),mech=createCampaignMechanic('c01'),s=mech.init('blue',{match:attempt.config}),r=createScenario(s,'c01',attempt.seed)
 const draft={revision:2,frames:[],events:[],savedAt:Date.now(),snapshot:createGameSnapshot(s),botCtx:{campaign:r,checkpointAttempt:attempt.id}}
 assert.equal(companyCheckpointRuntime(draft,attempt)?.stage,0)
 assert.equal(companyCheckpointRuntime(draft,{...attempt,id:'CAMP-other'}),null)
 assert.equal(companyCheckpointRuntime(draft,{...attempt,seed:attempt.seed+1}),null)
 assert.equal(companyCheckpointRuntime({...draft,snapshot:null},attempt),null)
 r.phase='failed';assert.equal(companyCheckpointRuntime(draft,attempt),null)
})
test('nearby observation reveals the concealed patrol only after five seconds',()=>{
 const mech=createCampaignMechanic('c01'),s=mech.init('blue',{match:createMatchConfig(MISSIONS.c01.mapId,'blue',60)}),r=createScenario(s,'c01',60)
 r.stage=2
 const patrol=s.outposts.find(o=>o.id==='red:company-patrol')!,scout=s.outposts.find(o=>o.side==='blue')!
 updateCompany(s,r,5);assert.equal(r.company!.patrolFound,false)
 scout.x=patrol.x+1;scout.y=patrol.y;scout.ready=true
 assert.equal(knownForce(s,'blue',patrol),false)
 for(let i=0;i<19;i++)updateCompany(s,r,.25)
 assert.equal(r.company!.patrolFound,false)
 updateCompany(s,r,.25);assert.equal(r.company!.patrolFound,true);assert.equal(knownForce(s,'blue',patrol),true)
})
test('a repeated split preserves the existing rear guard cohort instead of duplicating it',()=>{
 const mech=createCampaignMechanic('c04'),s=mech.init('blue',{match:createMatchConfig(MISSIONS.c04.mapId,'blue',60)}),r=createScenario(s,'c04',60)
 const own=s.outposts.find(o=>o.side==='blue')!,foe=s.outposts.find(o=>o.side==='red')!
 foe.x=own.x;foe.y=own.y+1;foe.ready=true
 assert.equal(isGroundPositionInContact(s,own),true)
 r.company!.rearGuards[own.id]=20;r.company!.guardCommitted=20
 companyTroopEvent(s,r,{type:'transfer',fromId:own.id,toId:'blue:column:guard',troops:30,sourceBefore:40})
 assert.equal(r.company!.rearGuards[own.id],10)
 assert.equal(r.company!.rearGuards['blue:column:guard'],15)
 assert.equal(r.company!.guardCommitted,25);assert.ok(validCompanyState(r.company))
 companyTroopEvent(s,r,{type:'loss',id:own.id,before:10,after:4})
 assert.equal(r.company!.guardLost,6)
})
test('an unspawned assault cannot bypass the disengagement lesson',()=>{
 const mech=createCampaignMechanic('c04'),s=mech.init('blue',{match:createMatchConfig(MISSIONS.c04.mapId,'blue',60)}),r=createScenario(s,'c04',60),g=COMPANY_OPERATIONS.c04.stages[2]
 assert.equal(companyReleased(s,r,g),false)
 r.stageWaves=g.waves.length;r.stageStartedTroops=32;r.waveLedger={'red:wave':32}
 assert.equal(companyReleased(s,r,g),false)
 r.waveLedger={};assert.equal(companyReleased(s,r,g),true)
})
test('destroying a gun cannot satisfy an order to capture it',()=>{
 const mech=createCampaignMechanic('c04'),s=mech.init('blue',{match:createMatchConfig(MISSIONS.c04.mapId,'blue',60)}),r=createScenario(s,'c04',60)
 s.redArt.hp=0;s.redArt.neutralizedBy='destroyed';updateScenario(s,r)
 assert.equal(r.phase,'failed');assert.match(r.failure,/захватить/)
})
test('the optional western cover is credited only when held without an enemy presence',()=>{
 const mech=createCampaignMechanic('c10'),s=mech.init('blue',{match:createMatchConfig(MISSIONS.c10.mapId,'blue',60)}),r=createScenario(s,'c10',60),p=COMPANY_OPERATIONS.c10.areas.left
 r.stage=3
 const own=s.outposts.find(o=>o.side==='blue')!;own.x=p.x;own.y=p.y;own.ready=true
 updateCompany(s,r,.25);assert.notEqual(r.company!.westCovered,true)
 s.outposts=s.outposts.filter(o=>o.side!=='red'||Math.hypot(o.x-p.x,o.y-p.y)>1.15)
 updateCompany(s,r,.25);assert.equal(r.company!.westCovered,true)
 assert.ok(r.events.some(e=>e.text.startsWith('Дополнительная задача')))
})
