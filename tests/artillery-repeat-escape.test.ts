import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {createBotCtx} from '../src/core/mechanics/mechanic1/bot'
import {moveArtillery,updateGameState} from '../src/core/mechanics/mechanic1/update'

function exercise(restore:boolean){
 const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai'}),sec=s.sectors[4],g=sec.game,gun=g.blueArt,actions:string[]=[]
 const step=()=>{updateGameState(g,.05,{baseRegeneration:false});s.time=g.time}
 for(let hit=0;hit<3;hit++){
  while(gun.moving||gun.redeployTimer>0)step()
  g.time+=1;s.time=g.time;const previous={x:gun.x,y:gun.y};gun.hp--
  const issued=tickBattalion(s,4,'blue');assert.equal(issued[0]?.type,'art_move',`hit ${hit+1}`)
  actions.push(JSON.stringify(issued[0]))
  let limit=1000;while((gun.moving||gun.redeployTimer>0)&&limit-->0)step()
  assert.ok(limit>0,'legal escape completes');assert.notDeepEqual({x:gun.x,y:gun.y},previous)
  if(restore){const sector=sec as any;sector.bots.blue=createBotCtx('exam',JSON.parse(JSON.stringify(sector.bots.blue)))}
  for(let i=0;i<3;i++){g.time+=1;s.time=g.time;assert.ok(tickBattalion(s,4,'blue').every(a=>a.type!=='art_move'),'old hit must not cause ping-pong')}
 }
 return {actions,position:{x:gun.x,y:gun.y},hp:gun.hp}
}
test('an authored two-position gun leaves after repeated hits without ping-pong; restored memory behaves identically',()=>{
 assert.deepEqual(exercise(true),exercise(false))
})
test('artillery route across the uncrossed river in RO-06 is rejected before an empty movement starts',()=>{
 const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai'}),g=s.sectors[5].game
 assert.equal(g.match.terrainRules,2);assert.equal(g.redArt.x,7);assert.equal(g.redArt.y,0)
 assert.equal(moveArtillery(g,'red',6,0),false)
 assert.equal(g.redArt.moving,false)
})
