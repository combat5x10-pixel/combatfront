import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { buildFirebaseV2Rules } from '../scripts/build-firebase-v2-rules.mjs'
import { createFirebaseMatchConfig } from '../src/firebase/terrainConfig'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { updateGameState } from '../src/core/mechanics/mechanic1/update'
import { createGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import { captureReplayFrame } from '../src/game/replayFrame'
import { artilleryFirebasePayload } from '../src/game/artilleryStorage'
import { evaluateRules, treeValid } from './firebase-rules-harness'

const active=JSON.parse(readFileSync('database.rules.json','utf8'))
const candidate=JSON.parse(readFileSync('rules/database.v2.rules.json','utf8'))
const paused=JSON.parse(readFileSync('rules/database.v2-paused.rules.json','utf8'))
const rules=candidate.rules,room=rules.rooms.$roomId
const config=(v:0|1|2)=>createFirebaseMatchConfig('flat-v1','blue',v>0,17,v===2)
const game=(v:0|1|2)=>initGameState('blue',{match:config(v)})
const dbRoot=(match:any)=>({rooms:{ABCD:{config:match}}})

test('V2 is a reproducible optional migration; active rules and pause keep their distinct capabilities',()=>{
  assert.deepEqual(candidate,buildFirebaseV2Rules(active))
  assert.deepEqual(paused,buildFirebaseV2Rules(active,false))
  assert.equal(active.rules._capabilities.terrainRulesV2,undefined)
  assert.equal(rules._capabilities.terrainRulesV2['.read'],'auth != null')
  assert.equal(rules._capabilities.terrainRulesV2['.write'],false)
  assert.equal(paused.rules._capabilities.terrainRulesV2['.read'],false)
  assert.deepEqual(paused.rules.rooms,rules.rooms,'pause keeps already started V2 rooms compatible')
  assert.equal(JSON.parse(readFileSync('firebase.json','utf8')).database.rules,'database.rules.json')
})
test('V2 readiness is explicit and config variants are immutable and closed',()=>{
  for(const v of [0,1,2] as const){assert.equal(treeValid(room.config,config(v)),true);assert.equal(treeValid(room.config,config(v),config(v)),true)}
  assert.equal(config(1).terrainRules,1);assert.equal(config(1).logisticsRules,undefined)
  assert.equal(config(2).terrainRules,2);assert.equal(config(2).logisticsRules,1)
  assert.equal(treeValid(active.rules.rooms.$roomId.config,config(2)),false)
  assert.equal(treeValid(room.config,config(2),config(1)),false)
  assert.equal(treeValid(room.config,{...config(2),extra:1}),false)
  assert.equal(treeValid(room.config,{...config(2),logisticsRules:2}),false)
  assert.equal(treeValid(room.config,{...config(2),logisticsRules:undefined}),false)
  for(const id of ['friendly:0','enemy:8'])assert.equal(treeValid(room.config,{...config(2),academyCommanderId:id}),true)
  for(const id of ['friendly:9','enemy:-1','other:1'])assert.equal(treeValid(room.config,{...config(2),academyCommanderId:id}),false)
  assert.equal(treeValid(room.config,{...config(2),academyCommanderId:'enemy:1'},{...config(2),academyCommanderId:'enemy:2'}),false)
})
test('V2 checkpoints preserve fractional supply credit and enforce the exact room rules',()=>{
  for(const v of [0,1,2] as const){
    const s=game(v);updateGameState(s,.25)
    const state=createGameSnapshot(s),root=dbRoot(s.match),sync={tick:state.tick,lastSideSeq:{blue:0,red:0},state,updatedAt:Date.now()}
    assert.equal(treeValid(room.sync,sync,null,root),true,`v${v}`)
    if(v!==2)continue
    assert.ok(state.baseSupply);assert.ok(Object.values(state.baseSupply.sides.blue!.credit).every(n=>n>0&&n<1))
    const bad=structuredClone(sync);bad.state.match.logisticsRules=undefined
    assert.equal(treeValid(room.sync,bad,null,root),false)
    const time=structuredClone(state);time.baseSupply!.sides.blue!.at=state.time+1
    assert.equal(treeValid(room.sync.state,time),false)
    const credit=structuredClone(state);credit.baseSupply!.sides.blue!.credit[state.blueBases[0].id]=1.01
    assert.equal(treeValid(room.sync.state,credit),false)
    const unknown=structuredClone(state);unknown.baseSupply!.sides.blue!.credit.unknown=.5
    assert.equal(treeValid(room.sync.state,unknown),false)
    const empty=structuredClone(state);empty.baseSupply={revision:1,sides:{}}
    assert.equal(treeValid(room.sync.state,empty),true)
    const extra=structuredClone(state);(extra.baseSupply!.sides as any).green={at:0,credit:{}}
    assert.equal(treeValid(room.sync.state,extra),false)
  }
})
test('V2 replay frames accept bounded supply channels while old V1 archives remain readable',()=>{
  const online=room.replayChunks.$generationId.$chunkId.frames.$frameId
  const training=rules.trainingReplayChunks.$uid.$trainingId.$generationId.$chunkId.frames.$frameId
  for(const v of [0,1,2] as const){
    const s=game(v),frame=artilleryFirebasePayload(captureReplayFrame(s),true)
    assert.equal(treeValid(online,frame,null,dbRoot(s.match)),true,`online v${v}`)
    assert.equal(treeValid(training,frame),true,`training v${v}`)
  }
  const s=game(2),frame=captureReplayFrame(s),root=dbRoot(s.match)
  assert.ok(frame.supplyChannels!.length>0&&frame.supplyChannels!.length<=80)
  for(const schema of [online,training]){
    assert.equal(treeValid(schema,{...frame,terrainRules:3},null,root),false)
    assert.equal(treeValid(schema,{...frame,logisticsRules:undefined},null,root),false)
    assert.equal(treeValid(schema,{...frame,supplyChannels:Array.from({length:80},()=>frame.supplyChannels![0])},null,root),true)
    assert.equal(treeValid(schema,{...frame,supplyChannels:Array.from({length:81},()=>frame.supplyChannels![0])},null,root),false)
    const bad=structuredClone(frame);bad.supplyChannels![0].blockedBy=Array.from({length:201},()=> 'enemy')
    assert.equal(treeValid(schema,bad,null,root),false)
    const good=structuredClone(frame);good.supplyChannels![0].blockedBy=['enemy']
    assert.equal(treeValid(schema,good,null,root),true)
  }
})
test('V2 archives accept exact terrain evidence and reject malformed coefficients',()=>{
  const online=room.replayChunks.$generationId.$chunkId.events.$eventId
  const training=rules.trainingReplayChunks.$uid.$trainingId.$generationId.$chunkId.events.$eventId
  const event={id:'event:1:1',tick:1,seconds:.05,type:'terrain-effect',to:{col:1,row:2},terrain:{kind:'artillery',terrainRules:2,cover:.75,height:1,exposure:1,rawDamage:5,adjustedDamage:3.75,actualDamage:3.75}}
  for(const schema of [online,training]){
    assert.equal(treeValid(schema,event),true)
    assert.equal(treeValid(schema,{...event,terrain:undefined}),false)
    assert.equal(treeValid(schema,{...event,type:'command'}),false)
    assert.equal(treeValid(schema,{...event,terrain:{...event.terrain,cover:3}}),false)
    assert.equal(treeValid(schema,{...event,terrain:{...event.terrain,blocker:{col:10,row:0}}}),false)
  }
})
test('V2 replay manifests preserve versions and commander identity without relaxing host ownership',()=>{
  const match={...config(2),academyCommanderId:'friendly:3'},root=dbRoot(match)
  const manifest={revision:2,authoritative:true,mapId:match.mapId,tickMs:50,durationSeconds:1,blueNickname:'B',redNickname:'R',terrainRules:2,logisticsRules:1,academyCommanderId:'friendly:3',complete:true,generationId:'generation-1',checksum:'cafebabe',chunkCount:1,frameCount:1,eventCount:0,frames:[],events:[]}
  assert.equal(treeValid(room.replay,manifest,null,root),true)
  assert.equal(treeValid(rules.trainingReplays.$uid.$trainingId,manifest),true)
  assert.equal(treeValid(room.replay,{...manifest,terrainRules:1},null,root),false)
  assert.equal(treeValid(room.replay,{...manifest,academyCommanderId:'enemy:3'},null,root),false)
  assert.equal(room.replay['.write'],active.rules.rooms.$roomId.replay['.write'])
  assert.equal(rules.trainingReplayChunks.$uid['.read'],active.rules.trainingReplayChunks.$uid['.read'])
  const fields=['config/terrainRules','config/logisticsRules','config/academyCommanderId']
  for(const field of fields)assert.ok(room['.write'].includes(`newData.child('${field}').val() == data.child('${field}').val()`))
  assert.equal(evaluateRules(rules._capabilities.terrainRulesV2['.read'],null),true)
})
test('candidate rules use only documented RTDB methods',()=>{
  const supported=new Set(['val','child','parent','exists','hasChild','hasChildren','getPriority','isNumber','isString','isBoolean','contains','beginsWith','endsWith','replace','toLowerCase','toUpperCase','matches'])
  const visit=(node:any)=>{for(const [key,value]of Object.entries(node)){
    if(value&&typeof value==='object')visit(value)
    else if(key.startsWith('.')&&typeof value==='string')for(const match of value.matchAll(/\.([A-Za-z]+)\(/g))assert.ok(supported.has(match[1]),match[1])
  }}
  visit(rules)
})
