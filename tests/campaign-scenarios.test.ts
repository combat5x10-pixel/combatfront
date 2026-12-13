import assert from 'node:assert/strict'
import {playTerrain} from './campaign-terrain-player'
import {playRevision4} from './campaign-combat-player'
import {OPERATIONS} from '../src/game/campaign/operations'
import { test } from 'node:test'
import { createMatchConfig } from '../src/core/match'
import { createCampaignMechanic } from '../src/game/campaign/mechanic'
import { MISSIONS, MISSION_IDS, campaignCareer } from '../src/game/campaign/catalog'
import { createScenario, validScenarioSnapshot, scenarioLayout, scenarioStatus, recordScenarioCommand, updateScenario, groundPoint, type ScenarioId, type Point } from '../src/game/campaign/scenarios'
import { createGameSnapshot, isValidGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import { canSideObserveCell, deployTroops, fireArtillery, isGroundPositionInContact, moveArtillery } from '../src/core/mechanics/mechanic1/update'
const ids=MISSION_IDS.filter((id):id is ScenarioId=>id!=='01')
function start(id:ScenarioId,seed=60){
  const mechanic=createCampaignMechanic(id),s=mechanic.init('blue',{match:createMatchConfig(MISSIONS[id].mapId,'blue',seed)})
  const r=createScenario(s,id,seed)
  const tick=(dt=.05)=>{mechanic.update(s,dt);updateScenario(s,r)}
  const deploy=(from:Point,to:Point,pct=100)=>{const result=deployTroops(s,from.x,from.y,to.x,to.y,'blue',pct);if(result)recordScenarioCommand(s,r,{type:'deploy',payload:{fromX:from.x,fromY:from.y,toX:to.x,toY:to.y,percentage:pct}});return !!result}
  const move=()=>{const to=scenarioLayout(id).art;const ok=moveArtillery(s,'blue',to.x,to.y);if(ok)recordScenarioCommand(s,r,{type:'art_move',payload:{toX:to.x,toY:to.y}});return ok}
  const fire=(p:Point)=>{const ok=fireArtillery(s,'blue',Math.round(p.x),Math.round(p.y));if(ok)recordScenarioCommand(s,r,{type:'artillery',payload:{toX:p.x,toY:p.y}});return ok}
  return {s,r,tick,deploy,move,fire,mechanic}
}
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
for(const id of ids)test(`${id}: campaign map and guns survive a strict local snapshot`,()=>{
  const {s,r,mechanic}=start(id),snapshot=createGameSnapshot(s)
  assert.ok(validScenarioSnapshot(r,id,r.seed,snapshot));assert.ok(isValidGameSnapshot(snapshot,true));assert.equal(isValidGameSnapshot(snapshot),false)
  const target=mechanic.init('blue',{match:s.match});assert.ok(mechanic.hydrateSnapshot(target,snapshot,'blue'))
  assert.deepEqual(createScenario(target,id,r.seed,JSON.parse(JSON.stringify(r))),r)
  assert.equal(target.blueArt.hp>0,MISSIONS[id].blueArt);assert.equal(target.redArt.hp>0,MISSIONS[id].redArt)
})
test('career recognizes all ten chapters, seven unique awards and the final colonel rank',()=>{
  const c=campaignCareer(MISSION_IDS);assert.equal(c.rank,'Полковник');assert.equal(c.awards.length,7);assert.equal(c.position,'Командир батальона')
  assert.equal(campaignCareer(['01','01']).awards.length,1)
})
test('cohort follows native split and merge, reserves cannot impersonate evacuated soldiers',()=>{
  const {s,r,deploy,tick}=start('03'),l=scenarioLayout('03'),group=s.outposts.find(o=>o.id==='campaign-veres')!
  assert.ok(deploy(group,l.rear[1],75))
  assert.equal(Object.values(r.ledger).reduce((a,b)=>a+b,0),40)
  assert.ok(deploy(s.blueBases[0],l.rear[0]))
  for(let i=0;i<240;i++)tick()
  assert.ok(r.evacuated>=29&&r.evacuated<=30)
  assert.equal(r.phase==='complete',false)
  assert.ok(Object.values(r.ledger).reduce((a,b)=>a+b,0)<=10)
  const snapshot=createGameSnapshot(s),restored=start('03')
  assert.ok(restored.mechanic.hydrateSnapshot(restored.s,snapshot,'blue'))
  assert.deepEqual(createScenario(restored.s,'03',r.seed,structuredClone(r)).ledger,r.ledger)
})
test('resume rejects a controller with foreign cohorts or future timestamps before hydration',()=>{
  const {s,r}=start('03'),snap=createGameSnapshot(s)
  assert.equal(validScenarioSnapshot({...r,ledger:[]},'03',60,snap),false)
  assert.equal(validScenarioSnapshot({...r,ledger:{missing:40}},'03',60,snap),false)
  assert.equal(validScenarioSnapshot({...r,ledger:{'campaign-veres':45}},'03',60,snap),false)
  assert.equal(validScenarioSnapshot({...r,evacuated:1},'03',60,snap),false)
  assert.equal(validScenarioSnapshot({...r,phaseAt:99},'03',60,snap),false)
  assert.equal(validScenarioSnapshot({...r,lastKnownArt:{x:50,y:0,seenAt:0,source:'observed'}},'03',60,snap),false)
})
test('artillery loss fails only missions that actually contain own artillery',()=>{
  const a=start('04');a.s.blueArt.hp=0;a.tick();assert.equal(a.r.phase,'failed')
  const b=start('02');b.tick();assert.notEqual(b.r.phase,'failed')
})
test('idle artillery defence cannot be completed without holding a defensive position',()=>{
  for(const seed of [60,61,62]){const a=start('04',seed);for(let t=0;t<2000&&a.r.phase!=='failed';t++)a.tick(.1);assert.notEqual(a.r.phase,'complete')}
})
test('new unseen artillery position does not move its last known intelligence marker',()=>{
  const {s,r,tick}=start('06');const original=structuredClone(r.lastKnownArt)
  s.redArt.x=0;s.redArt.visible=false;tick();assert.deepEqual(r.lastKnownArt,original)
})

// Independent policies use public current objectives, own units and observed enemies.
// No completion flag, entity, HP or enemy force is edited by either player.
for(const id of ids)for(const seed of [60,61,62])test(`${id}/${seed%3}: all operation stages finish through legal commands`,()=>{
  const result=['02','03','05','09'].includes(id)?playTerrain(id,seed):playRevision4(id,seed)
  assert.equal(result.phase,'complete',JSON.stringify(result))
  assert.deepEqual(result.completedStages,OPERATIONS[id].stages.map(s=>s.title))
  assert.ok(result.time>60)
  const commands=typeof result.commands==='number'?result.commands:result.commands.length
  assert.ok(commands>1,`A single action completed an entire operation: ${commands}`)
  if(Array.isArray(result.commands))for(let i=1;i<result.commands.length;i++)assert.ok(result.commands[i].time-result.commands[i-1].time>=2.5-1e-6)
})

test('an intact gun cannot trap a commander with no infantry in the final operation',()=>{
  const {s,r,tick}=start('10');s.blueBases.forEach(b=>b.troops=0);s.outposts=s.outposts.filter(o=>o.side==='red');s.columns=s.columns.filter(o=>o.side==='red')
  tick();assert.equal(s.blueArt.hp,9);assert.equal(r.phase,'failed');assert.match(r.failure,/Пехоты/)
})
test('early evacuation does not skip the corridor battle or award a one-command victory',()=>{
  for(const id of ['03','09'] as ScenarioId[]){
    const {s,r,deploy,tick}=start(id),rear=scenarioLayout(id).rear
    for(const group of s.outposts.filter(o=>o.side==='blue'&&o.id.startsWith('campaign-')))deploy(group,rear[0])
    for(let i=0;i<350;i++)tick(.1)
    assert.notEqual(r.phase,'complete');assert.ok(r.completedStages.length<OPERATIONS[id].stages.length)
    assert.ok(r.launched>0)
  }
})
test('destroying the enemy gun early still leaves the operation and counterattacks to finish',()=>{
  const {s,r,tick}=start('10');s.redArt.hp=0
  r.stage=1;r.completedStages=[OPERATIONS['10'].stages[0].title]
  for(let i=0;i<50;i++)tick(.1)
  assert.notEqual(r.phase,'complete');assert.ok(r.launched>0);assert.equal(r.completedStages.length,1)
})
test('banked hold time cannot finish a stage after its objectives are lost',()=>{
  const {s,r,tick}=start('05'),op=OPERATIONS['05']
  r.stage=3;r.completedStages=op.stages.slice(0,3).map(g=>g.title);r.stageWaves=op.stages[3].waves.length;r.stageHold=200
  s.redArt.hp=0;s.outposts=s.outposts.filter(o=>o.side==='blue');s.blueArt.x=9;s.blueArt.y=19
  tick();assert.notEqual(r.phase,'complete');assert.equal(r.stage,3)
})
test('one rear group can hold an overlapping reception objective without a false shortage defeat',()=>{
  const {s,r,tick}=start('05'),op=OPERATIONS['05']
  r.stage=3;r.completedStages=op.stages.slice(0,3).map(g=>g.title);r.stageWaves=op.stages[3].waves.length
  s.outposts=s.outposts.filter(o=>o.side==='blue');Object.assign(s.outposts[0],{x:8,y:17,troops:20});s.blueBases.forEach(b=>b.troops=0);s.blueArt.x=9;s.blueArt.y=19
  for(let i=0;i<170&&r.phase!=='complete';i++)tick(.1)
  assert.equal(r.phase,'complete',r.failure)
})
test('static defence holds its ground instead of following a global attack order',()=>{
  const {s,r,tick}=start('06');const before=s.outposts.filter(o=>o.side==='red').map(o=>({id:o.id,x:o.x,y:o.y}))
  for(let i=0;i<200;i++)tick(.1)
  for(const initial of before.filter(o=>o.id.includes('garrison'))){const current=s.outposts.find(o=>o.id===initial.id);assert.ok(current);assert.equal(current.x,initial.x);assert.equal(current.y,initial.y)}
  assert.equal(r.stage,0)
})
test('replaying a mission changes the enemy entry axis even on maps without left/right labels',()=>{
  const entries=[60,61,62].map(seed=>{const {s,r,tick}=start('03',seed);for(let i=0;i<90&&!r.launched;i++)tick(.1);const role=Object.values(r.roles).find(d=>d.kind==='assault');assert.ok(role);return `${role.home.x},${role.home.y}`})
  assert.equal(new Set(entries).size,3)
})
