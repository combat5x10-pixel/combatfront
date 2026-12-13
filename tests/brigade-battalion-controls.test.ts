import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,applyBrigadeCommand,type BrigadeState,type Convoy} from '../src/game/brigade/model'
import {battalionPointerCommand} from '../src/game/brigade/battalion-input'
import {battalionHud} from '../src/game/brigade/battalion-hud'
import {beginBattleGesture,battleCellCenter,moveBattleGesture,type BattleViewport} from '../src/core/battleGesture'
import {isArtilleryMoveCell,moveArtillery} from '../src/core/mechanics/mechanic1/update'
import {validBrigadeCommand} from '../server/brigade.mjs'
const make=()=>createBrigade({count:9,seed:42,difficulty:'basic',officers:'people'})

test('tap in an enlarged gun hitbox moves to the actual adjacent cell, both sides and all nine districts',()=>{
 for(const side of ['blue','red'] as const)for(let sector=0;sector<9;sector++){
  const s=make(),g=s.sectors[sector].game,gun=side==='blue'?g.blueArt:g.redArt
  const target=[gun.x-1,gun.x+1].map(col=>({col,row:Math.round(gun.y)})).find(p=>isArtilleryMoveCell(side,p.col,p.row,g.match.mapId)&&moveArtillery(structuredClone(g),side,p.col,p.row))!
  if(!target){assert.equal(side,'red');assert.equal(sector,5,'the existing impassable rear corridor cannot be crossed');continue}
  const viewport:BattleViewport={x:0,y:0,width:232,height:464,side},center=battleCellCenter(target,viewport)
  center.x+=(gun.x>target.col?1:-1)*viewport.width/10*.4
  const gesture=beginBattleGesture(g,1,center,viewport)
  assert.equal(gesture?.source.kind,'artillery','tap belongs to the adjacent free cell but still captures the expanded gun source')
  const command=battalionPointerCommand(g,side,sector,gesture,target,false,100)
  assert.deepEqual(command,{type:'artillery',sector,to:target})
  assert.equal(gun.moving,false,'preview cannot move the authoritative gun')
  const wire=JSON.parse(JSON.stringify(command)),seat={side,sector}
  assert.equal(validBrigadeCommand(wire,seat,9),true)
  assert.equal(applyBrigadeCommand(s,seat,wire),null)
  assert.equal(gun.targetX,target.col);assert.equal(gun.targetY,target.row);assert.equal(gun.moving,true)
  assert.equal(applyBrigadeCommand(make(),{side,sector:-1},wire),'Комбриг ставит задачи; отрядами управляет комбат')
 }
})
test('dragging a gun into its free rear corridor relocates; dragging into the field still fires',()=>{
 for(const side of ['blue','red'] as const){
  for(const relocate of [true,false]){
   const s=make(),g=s.sectors[4].game,gun=side==='blue'?g.blueArt:g.redArt,viewport:BattleViewport={x:0,y:0,width:232,height:464,side}
   const from={col:Math.round(gun.x),row:Math.round(gun.y)},target=relocate?{col:from.col===2?3:from.col-1,row:from.row}:{col:from.col,row:side==='blue'?10:9}
   const gesture=beginBattleGesture(g,1,battleCellCenter(from,viewport),viewport)!
   moveBattleGesture(gesture,battleCellCenter(target,viewport),viewport)
   const command=battalionPointerCommand(g,side,4,gesture,target,true,100)
   assert.equal(command?.type,relocate?'artillery':'fire')
   assert.equal(applyBrigadeCommand(s,{side,sector:4},JSON.parse(JSON.stringify(command))),null)
   assert.equal(gun.moving,relocate);assert.equal(g.projectiles.length,relocate?0:1)
  }
 }
})
test('invalid or unavailable relocation never becomes an accidental shot',()=>{
 const s=make(),g=s.sectors[4].game,gun=g.blueArt,viewport:BattleViewport={x:0,y:0,width:232,height:464,side:'blue'}
 const from={col:gun.x,row:gun.y},target={col:gun.x===2?3:gun.x-1,row:gun.y},gesture=beginBattleGesture(g,1,battleCellCenter(from,viewport),viewport)!
 assert.equal(battalionPointerCommand(g,'blue',4,gesture,target,true,100)?.type,'artillery','the destination is otherwise available')
 gun.hp=0
 assert.equal(battalionPointerCommand(g,'blue',4,gesture,target,true,100),null)
 assert.equal(battalionPointerCommand(g,'blue',4,gesture,target,false,100),null)
 assert.equal(battalionPointerCommand(g,'blue',4,gesture,null,true,100),null)
 assert.equal(battalionPointerCommand(g,'blue',4,null,{col:0,row:19},false,100),null)
 assert.equal(g.projectiles.length,0)
})
function entry(s:BrigadeState,sector:number,side:'blue'|'red',amount:number):Convoy{
 const x=side==='red'?.97:.57,y=(sector+.5)/9
 return {id:++s.sequence,side,from:sector,to:sector,amount,kind:'reinforce',elapsed:0,duration:1,route:[{x,y},{x,y}]}
}
test('district HUD exposes public strength totals and only actual opposing reserve ingress',()=>{
 const s=make();s.reserve.blue.fill(0);s.reserve.red.fill(0)
 s.sectors[4].game.redBases[0].troops=7
 const before=JSON.stringify(s.sectors[4].game.fieldIntel)
 assert.deepEqual(battalionHud(s,4,'blue').enemy,{total:82,bases:82,field:0})
 assert.equal(battalionHud(s,4,'red').own.total,82)
 assert.equal(JSON.stringify(s.sectors[4].game.fieldIntel),before,'aggregate display does not alter fog or contacts')
 for(const [amount,size] of [[0,null],[99,'small'],[100,'medium'],[250,'large']] as const){
  s.convoys=[entry(s,4,'red',amount)]
  assert.equal(battalionHud(s,4,'blue').incomingSize,size)
 }
 s.convoys=[entry(s,4,'blue',500)];assert.equal(battalionHud(s,4,'blue').incoming,0)
 assert.equal(battalionHud(s,4,'red').incoming,500)
 s.convoys=[entry(s,2,'red',250)];s.convoys[0].to=4;s.reserve.red[4]=500
 assert.equal(battalionHud(s,4,'blue').incoming,0,'neither future destination nor waiting reserve is entry')
 s.convoys=[entry(s,4,'red',250)];s.convoys[0].paused=true
 assert.equal(battalionHud(s,4,'blue').incoming,0)
})

test('target selection follows rendered force visibility, not the visibility of a concealed cell',async()=>{
 const {initGameState}=await import('../src/core/mechanics/mechanic1/init')
 const {createMatchConfig}=await import('../src/core/match')
 const {knownForce,markFiring}=await import('../src/core/mechanics/mechanic1/terrain-experiment')
 const {canSideObserveCell}=await import('../src/core/mechanics/mechanic1/update')
 const {battalionVisibleTarget}=await import('../src/game/brigade/battalion-input')
 const g=initGameState('blue',{match:createMatchConfig('ravines-v1','blue',729)})
 const hidden={id:'hidden',side:'red' as const,x:2,y:8,troops:7,ready:true,range:1,size:1,level:1,buildTimer:0,buildDuration:0,connected:false,withdrawalLocked:false}
 g.outposts=[hidden,{...hidden,id:'observer',side:'blue',x:1,troops:60}]
 assert.equal(canSideObserveCell(g,'blue',2,8),true)
 assert.equal(knownForce(g,'blue',hidden),false)
 assert.equal(battalionVisibleTarget(g,'blue',{col:2,row:8}),false)
 markFiring(g,hidden)
 assert.equal(knownForce(g,'blue',hidden),true)
 assert.equal(battalionVisibleTarget(g,'blue',{col:2,row:8}),true)
})

test('relocation feedback does not mislabel selecting a friendly rear post or dragging troops',async()=>{
 const {battalionRelocationIntent}=await import('../src/game/brigade/battalion-input')
 const g=make().sectors[4].game,target={col:g.blueArt.x===2?3:g.blueArt.x-1,row:g.blueArt.y}
 assert.equal(battalionRelocationIntent(g,'blue',null,target,false),true)
 g.outposts.push({id:'rear-post',side:'blue',x:target.col,y:target.row,troops:10,ready:true,range:1,size:1,level:1,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 assert.equal(battalionPointerCommand(g,'blue',4,null,target,false,100),null)
 assert.equal(g.fieldIntel?.selectedId,'rear-post')
 assert.equal(battalionRelocationIntent(g,'blue',null,target,false),false)
 const viewport:BattleViewport={x:0,y:0,width:232,height:464,side:'blue'},base=g.blueBases[0]
 const gesture=beginBattleGesture(g,2,battleCellCenter({col:base.x,row:base.y},viewport),viewport)
 assert.equal(battalionRelocationIntent(g,'blue',gesture,target,true),false)
})
