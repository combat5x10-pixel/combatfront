import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {createMatchConfig,createLegacyMatchConfig} from '../src/core/match'
import {createFirebaseMatchConfig} from '../src/firebase/terrainConfig'
import {artilleryFirebasePayload} from '../src/game/artilleryStorage'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {captureReplayFrame} from '../src/game/replayFrame'

const rules=JSON.parse(readFileSync('database.rules.json','utf8')).rules,room=rules.rooms.$roomId
// Evaluate the checked-in boolean expressions against database-shaped fixtures.
// This complements, and does not claim to replace, Firebase Emulator validation.
class Snapshot{
 constructor(public value:any,private owner?:Snapshot){}
 val(){return this.exists()?this.value:null}
 child(path:string):Snapshot{return String(path).split('/').reduce((v,k)=>new Snapshot(v.value?.[k],v),this)}
 parent(){return this.owner??new Snapshot(null)}
 exists():boolean{return this.value!==undefined&&this.value!==null&&(typeof this.value!=='object'||Object.values(this.value).some(v=>new Snapshot(v).exists()))}
 hasChildren(keys?:string[]){return keys?keys.every(k=>this.child(k).exists()):this.value!==null&&typeof this.value==='object'&&this.exists()}
 isNumber(){return typeof this.value==='number'&&Number.isFinite(this.value)}
 isString(){return typeof this.value==='string'}
 isBoolean(){return typeof this.value==='boolean'}
}
function allows(rule:any,value:any,old:any=null,root:any={},bindings:Record<string,string>={}){
 const expression=rule['.validate']
 if(typeof expression==='boolean')return expression
 const vars={$roomId:'ABCD',$frameId:'0',...bindings}
 // Only translate documented string helpers; Snapshot deliberately has no invented count API.
 const js=expression.replaceAll('.matches(','.match(').replaceAll('.beginsWith(','.startsWith(')
 return Boolean(Function('newData','data','root','auth','now',...Object.keys(vars),`return (${js})`)(new Snapshot(value),new Snapshot(old),new Snapshot(root),{uid:'host'},Date.now(),...Object.values(vars)))
}
function treeValid(rule:any,value:any,old:any=null,root:any={},bindings:Record<string,string>={}):boolean{
 if(!new Snapshot(value).exists())return true // Firebase omits empty collections and skips validation on deletions.
 if(rule['.validate']!==undefined&&!allows(rule,value,old,root,bindings))return false
 for(const [key,child] of Object.entries(value??{})){
  if(typeof value!=='object')break
  const wildcard=Object.keys(rule).find(k=>k.startsWith('$'))
  const sub=rule[key]??rule[wildcard??'']
  const vars=rule[key]||!wildcard?bindings:{...bindings,[wildcard]:key}
  if(sub&&!treeValid(sub,child,old?.[key],root,vars))return false
 }
 return true
}
test('deployed Firebase V1 and historical configs remain valid; local V2 cannot silently enter the old schema',()=>{
 for(const map of ['flat-v1','valley-v1','highlands-v1','ravines-v1','mining-v1','floodplain-v1'] as const){
  const current=createFirebaseMatchConfig(map,'blue',true,1),legacy=createLegacyMatchConfig(map,'blue',1)
  assert.equal(allows(room.config,current),true,map)
  assert.equal(treeValid(room.config,current),true,map)
  assert.equal(allows(room.config,legacy),true,map)
  assert.deepEqual(createFirebaseMatchConfig(map,'blue',false,1),legacy)
  assert.equal(allows(room.config,current,legacy),false)
  assert.equal(allows(room.config,legacy,current),false)
  assert.equal(allows(room.config,{...current,terrainRules:2}),false)
  assert.equal(treeValid(room.config,createMatchConfig(map,'blue',1)),false,'local V2 needs a separately deployed schema')
  assert.equal(treeValid(room.config,{...current,logisticsRules:1}),false)
  assert.equal(treeValid(room.config,{...current,extra:1}),false)
 }
})
test('checkpoint requires matching terrain version and valid bounded intel',()=>{
 const state=createGameSnapshot(initGameState('blue',{match:createFirebaseMatchConfig('flat-v1','blue',true,7)}))
 const root={rooms:{ABCD:{config:state.match}}},sync={tick:0,lastSideSeq:{blue:0,red:0},state,updatedAt:Date.now()}
 assert.equal(allows(room.sync,sync,null,root),true)
 assert.equal(treeValid(room.sync.state,state),true)
 const remote=artilleryFirebasePayload(sync,true)
 assert.equal(remote.state.match.terrainRules,1,'checkpoint schema requires the match marker to survive remote adaptation')
 assert.equal(allows(room.sync,remote,null,root),true)
 const newer=createGameSnapshot(initGameState('blue',{match:createMatchConfig('flat-v1','blue',7)}))
 assert.equal(treeValid(room.sync.state,newer),false,'deployed V1 state validation must reject local V2')
 const mismatch=structuredClone(sync);delete mismatch.state.match.terrainRules
 assert.equal(allows(room.sync,mismatch,null,root),false)
 const noIntel=structuredClone(state);delete noIntel.fieldIntel
 assert.equal(treeValid(room.sync.state,noIntel),false)
 const broken=structuredClone(state);broken.fieldIntel!.contacts=[{side:'red',key:'target',observerId:'observer',x:12,y:1,kind:'troops',estimate:7,confidence:'confirmed',observedAt:1,deliveredAt:1}]
 assert.equal(treeValid(room.sync.state,broken),false)
 const compact=structuredClone(state);for(const k of ['contacts','pending','tracks','signatures','selectedId'])(compact.fieldIntel as any)[k]=undefined
 assert.equal(treeValid(room.sync.state,compact),true)
})
test('both replay archives accept current intel and reject malformed contacts',()=>{
 const state=initGameState('blue',{match:createFirebaseMatchConfig('flat-v1','blue',true,7)}),frame=artilleryFirebasePayload(captureReplayFrame(state),true)
 const localV2=captureReplayFrame(initGameState('blue',{match:createMatchConfig('flat-v1','blue',7)}))
 const online=room.replayChunks.$generationId.$chunkId.frames.$frameId
 const training=rules.trainingReplayChunks.$uid.$trainingId.$generationId.$chunkId.frames.$frameId
 for(const schema of [online,training]){
  assert.equal(treeValid(schema,frame),true)
  assert.equal(treeValid(schema,localV2),false,'V2 recordings belong in the full Sites archive')
  assert.equal(treeValid(schema,artilleryFirebasePayload(localV2,true)),false,'compatibility adapter must not disguise V2 as legacy')
  const bad=structuredClone(frame);bad.intel!.contacts=[{side:'red',key:'target',observerId:'observer',x:1,y:1,kind:'troops',estimate:7,confidence:'confirmed',observedAt:2,deliveredAt:1}]
  assert.equal(treeValid(schema,bad),false)
  assert.equal(treeValid(schema,{...frame,intel:{revision:2}}),false)
 }
 assert.equal(rules._capabilities.terrainRulesV1['.read'],'auth != null')
 assert.equal(rules._capabilities.terrainRulesV1['.write'],false)
})

test('bounded array keys reject excessive and noncanonical indexes',()=>{
 const contacts=room.sync.state.fieldIntel.contacts
 const contact={side:'red',key:'target',observerId:'observer',x:1,y:1,kind:'troops',estimate:7,confidence:'confirmed',observedAt:1,deliveredAt:1}
 assert.equal(treeValid(contacts,{'1023':contact}),true)
 for(const key of ['1024','-1','01','arbitrary'])assert.equal(treeValid(contacts,{[key]:contact}),false,key)
 const frame=artilleryFirebasePayload(captureReplayFrame(initGameState('blue',{match:createFirebaseMatchConfig('flat-v1','blue',true,7)})),true)
 const frames=room.replayChunks.$generationId.$chunkId.frames
 assert.equal(treeValid(frames,{'99':frame}),true)
 assert.equal(treeValid(frames,{'100':frame}),false)
 assert.equal(treeValid(frames,{'0':{...frame,unknown:1}}),false)
})
test('rules only call documented Realtime Database and string methods',()=>{
 const supported=new Set(['val','child','parent','exists','hasChild','hasChildren','getPriority','isNumber','isString','isBoolean','contains','beginsWith','endsWith','replace','toLowerCase','toUpperCase','matches'])
 const visit=(node:any)=>{for(const [key,value] of Object.entries(node)){
  if(typeof value==='object'&&value!==null)visit(value)
  else if(key.startsWith('.')&&typeof value==='string')for(const match of value.matchAll(/\.([A-Za-z]+)\(/g))assert.ok(supported.has(match[1]),`unsupported rules method ${match[1]}`)
 }}
 visit(rules)
})
