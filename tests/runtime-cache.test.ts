import test from 'node:test'
import assert from 'node:assert/strict'
import '../src/game/brigade/terrain'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {observerSeesCell,forceAlive,withFieldObservation,knownForce,concealedSmallGroup,fieldCanObserveCell,markFiring,type FieldForce} from '../src/core/mechanics/mechanic1/terrain-experiment'
import {getObservationRangeBonus,hasLineOfSight} from '../src/core/maps/terrain'
import {getMapDefinition,registerBrigadeMap} from '../src/core/maps/catalog'
import {baseSupplyStatus} from '../src/core/mechanics/mechanic1/base-supply'
import type {GameState,Outpost} from '../src/core/mechanics/mechanic1/game-types'
const game=()=>initGameState('blue',{match:createMatchConfig('brigade-7','blue',731)})
const post=(id:string,side:'blue'|'red',x:number,y:number):Outpost=>({id,side,x,y,troops:7,ready:true,range:1,size:1,level:1,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
// Pre-optimization geometry, independent of the cached implementation.
function canonical(s:GameState,o:FieldForce,x:number,y:number){
 const target={col:Math.round(x),row:Math.round(y)},from={col:Math.round(o.x),row:Math.round(o.y)}
 if(!forceAlive(o))return false
 if(('pathIndex'in o||'buildTimer'in o)&&Math.max(Math.abs(from.col-target.col),Math.abs(from.row-target.row))<=1)return true
 if('ready'in o&&!o.ready)return false
 const range=('lastRegen'in o?3:'range'in o?o.range+1:2)+getObservationRangeBonus(s.match.mapId,o.x,o.y,target.col,target.row)
 return Math.hypot(o.x-target.col,o.y-target.row)<=range&&hasLineOfSight(s.match.mapId,from,target,s.match.terrainRules)
}
test('cached observation equals canonical geometry through same-tick changes and hydration',()=>{
 const s=game(),p=post('observer','blue',3,10);s.outposts=[p]
 const check=()=>{for(const o of [...s.blueBases,...s.redBases,...s.outposts,...s.columns,s.blueArt,s.redArt])for(let row=0;row<20;row++)for(let col=0;col<10;col++)assert.equal(observerSeesCell(s,o,col,row),canonical(s,o,col,row))}
 check();check();p.x+=.49;check();p.y-=.51;check();p.range=4;check();p.ready=false;check();p.troops=0;check();p.ready=true;p.troops=50;check();s.blueArt.hp=0;check();s.blueArt.hp=9;check()
 s.match.terrainRules=1;check();s.match.terrainRules=2;check();s.match.mapId='ravines-v1';check()
 const copy=structuredClone(s);for(let row=0;row<20;row++)for(let col=0;col<10;col++)assert.equal(observerSeesCell(copy,copy.outposts[0],col,row),canonical(copy,copy.outposts[0],col,row))
})
test('supply cache tracks same-tick movement, death, identity, side and replaced maps',()=>{
 const s=game(),p=post('enemy','red',2,18);s.outposts=[p]
 const check=()=>{for(const side of ['blue','red'] as const)assert.deepEqual(baseSupplyStatus(s,side),baseSupplyStatus(structuredClone(s),side))}
 check();check();p.x=3;p.y=19;check();p.troops=0;check();p.troops=1;check();p.id='replacement';check();p.side='blue';check();p.side='red';check();s.blueBases[0].id='new-base';check()
 const column={id:'column',side:'red' as const,x:4,y:19,tx:4,ty:18,troops:10,arrived:false,path:[{col:4,row:19}],pathIndex:0,terrainExposure:1,connected:true,engagement:null,disengagingFromContactIds:[]}
 s.columns.push(column);check();column.arrived=true;check();column.arrived=false;column.x=5;check()
 const original=getMapDefinition('brigade-7'),replacement=structuredClone(original)
 replacement.cells.forEach(c=>{c.layers.passable=false})
 try{registerBrigadeMap(replacement);check();assert.equal(baseSupplyStatus(s,'blue').open,0)}finally{registerBrigadeMap(original)}
 check()
 const result=baseSupplyStatus(s,'blue');result.bases[0].blockedBy.push('external-mutation');result.channels.length=0;check()
})
test('read-only observation batches expire before same-tick mutations, including after exceptions',()=>{
 const s=initGameState('blue',{match:createMatchConfig('ravines-v1','blue',729)})
 const target=post('hidden','red',2,8),observer=post('observer','blue',1,8)
 s.outposts=[target,observer]
 const read=()=>[concealedSmallGroup(s,target),knownForce(s,'blue',target),fieldCanObserveCell(s,'blue',2,8)]
 const check=()=>{const expected=read();assert.deepEqual(withFieldObservation(s,()=>withFieldObservation(s,read)),expected);return expected}
 assert.equal(check()[0],true)
 s.outposts.push(post('fragment','red',2,8));assert.equal(check()[0],false)
 s.outposts.at(-1)!.troops=0;assert.equal(check()[0],true)
 markFiring(s,target);assert.equal(check()[0],false)
 s.time+=4;assert.equal(check()[0],true)
 assert.throws(()=>withFieldObservation(s,()=>{read();throw Error('interrupted render')}),/interrupted/)
 target.x=9;target.y=19;observer.troops=0;check()
})
