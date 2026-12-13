import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createBrigade} from '../src/game/brigade/model'
import {frontContacts} from '../src/game/brigade/contacts'
import {observedThreats} from '../src/game/brigade/operations'
import {getMapCell} from '../src/core/maps/terrain'
import {concealedSmallGroup,knownForce,updateFieldIntel} from '../src/core/mechanics/mechanic1/terrain-experiment'
import {createGameSnapshot,hydrateGameSnapshot,isValidGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import {validBrigadeSnapshot} from '../server/brigade.mjs'

const config={count:9 as const,seed:66,difficulty:'basic' as const,officers:'people' as const}
const post=(id:string,side:'blue'|'red',x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,ready:true,level:1,size:1,range:1,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})

test('every front size starts all districts with the same terrain rules',()=>{
 for(const count of [3,5,7,9] as const){
  const s=createBrigade({...config,count})
  assert.equal(s.config.terrainRules,2)
  assert.ok(s.sectors.every(sec=>sec.game.match.terrainRules===2&&sec.game.fieldIntel?.revision===1))
  assert.equal(validBrigadeSnapshot(s,s.config),true)
  const altered=structuredClone(s);delete altered.sectors[0].game.match.terrainRules
  assert.equal(validBrigadeSnapshot(altered,s.config),false)
 }
 const legacy=createBrigade(config,true)
 assert.ok(legacy.sectors.every(sec=>sec.game.match.terrainRules===undefined&&sec.game.fieldIntel===undefined))
 assert.equal(validBrigadeSnapshot(legacy,legacy.config),true)
})

test('all nine brigade districts hide covered scouts from the front and command AI until physical entry',()=>{
 const s=createBrigade(config)
 for(const sec of s.sectors){
  const g=sec.game
  for(const b of [...g.blueBases,...g.redBases])b.troops=0
  const cells=Array.from({length:200},(_,i)=>({x:i%10,y:Math.floor(i/10)}))
  const target=cells.find(p=>p.x<9&&getMapCell(g.match.mapId,p.x,p.y).layers.passable
   &&getMapCell(g.match.mapId,p.x+1,p.y).layers.passable
   &&getMapCell(g.match.mapId,p.x,p.y).layers.concealment!=='none')
  assert.ok(target,g.match.mapId)
  const hidden=post('scout','red',target.x,target.y,7),observer=post('searcher','blue',target.x+1,target.y,1)
  g.outposts=[hidden,observer];g.blueArt.x=observer.x;g.blueArt.y=observer.y;g.redArt.hp=0
  for(let i=0;i<60;i++){g.time++;updateFieldIntel(g)}
  assert.equal(concealedSmallGroup(g,hidden),true,g.match.mapId)
  assert.equal(knownForce(g,'blue',hidden),false)
  assert.equal(frontContacts(g,'blue').some(p=>p.id===hidden.id),false)
  assert.equal(observedThreats(sec,'blue').some(p=>p.id===hidden.id),false)
  observer.x=hidden.x;observer.y=hidden.y;updateFieldIntel(g)
  assert.equal(knownForce(g,'blue',hidden),true)
  assert.equal(frontContacts(g,'blue').some(p=>p.id===hidden.id),true)
  assert.equal(observedThreats(sec,'blue').some(p=>p.id===hidden.id),true)
  const copy=structuredClone(g)
  assert.equal(hydrateGameSnapshot(copy,createGameSnapshot(g),'blue'),true)
  assert.equal(concealedSmallGroup(copy,copy.outposts[0]),false)
 }
})

test('empty intel arrays omitted by database transport hydrate into usable state',()=>{
 const g=createBrigade(config).sectors[0].game,snapshot=createGameSnapshot(g)
 for(const key of ['contacts','pending','tracks','signatures','selectedId'] as const)delete (snapshot.fieldIntel as any)[key]
 assert.equal(isValidGameSnapshot(snapshot),true)
 assert.equal(hydrateGameSnapshot(g,snapshot,'blue'),true)
 assert.deepEqual(g.fieldIntel!.contacts,[])
 assert.deepEqual(g.fieldIntel!.pending,[])
 assert.deepEqual(g.fieldIntel!.tracks,[])
 assert.deepEqual(g.fieldIntel!.signatures,[])
 assert.doesNotThrow(()=>updateFieldIntel(g))
})
