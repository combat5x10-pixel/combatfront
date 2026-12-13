import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,applyBrigadeCommand} from '../src/game/brigade/model'
import {moveArtillery,updateGameState,isArtilleryMoveCell} from '../src/core/mechanics/mechanic1/update'
import {getMapCell,getFieldTraversalInfo} from '../src/core/maps/terrain'
import {battalionPointerCommand} from '../src/game/brigade/battalion-input'
import {beginBattleGesture,battleCellCenter,moveBattleGesture,type BattleViewport} from '../src/core/battleGesture'
import {mechanic1} from '../src/core/mechanics/mechanic1'
import {validBrigadeSnapshot} from '../server/brigade.mjs'

const make=()=>createBrigade({count:9,seed:42,difficulty:'exam',officers:'people'})
for(const side of ['blue','red'] as const)test(`${side}: every physically reachable rear/flank destination works in all nine districts while reloading`,()=>{
 const state=make()
 for(let sector=0;sector<9;sector++){
  const original=state.sectors[sector].game,gun=side==='blue'?original.blueArt:original.redArt,rear=side==='blue'?19:0
  // Independent reachability oracle, including interior detours around terrain.
  const reached=new Set([`${gun.x},${gun.y}`]),queue=[{col:gun.x,row:gun.y}]
  for(const a of queue)for(const [dc,dr] of [[1,0],[-1,0],[0,1],[0,-1]]){
   const b={col:a.col+dc,row:a.row+dr},key=`${b.col},${b.row}`
   if(reached.has(key)||b.col<0||b.col>9||b.row<0||b.row>19||Math.abs(b.row-rear)>4||!getMapCell(original.match.mapId,b.col,b.row).layers.passable||!getFieldTraversalInfo(original.match.mapId,a,b,20,true).passable)continue
   reached.add(key);queue.push(b)
  }
  let moves=0
  for(let row=0;row<20;row++)for(let col=0;col<10;col++){
   const g=structuredClone(original),art=side==='blue'?g.blueArt:g.redArt
   if(col===art.x&&row===art.y)continue
   g.blueArtReload=8;g.redArtReload=8;art.hp=1;art.redeployTimer=3;art.suppressed=true
   const expected=(row===rear||col===0||col===9)&&Math.abs(row-rear)<=4&&reached.has(`${col},${row}`)
   assert.equal(moveArtillery(g,side,col,row),expected,`RO ${sector+1} ${col},${row}`)
   if(!expected)continue
   moves++
   assert.ok(art.mobilityPath?.length);assert.ok(art.mobilityPath!.every(p=>Math.abs(p.row-rear)<=4))
   let ticks=0;while(art.moving&&ticks++<1800)updateGameState(g,.1,{baseRegeneration:false,artilleryObjective:false})
   assert.equal(art.moving,false,'route completes');assert.deepEqual([art.x,art.y],[col,row]);assert.equal(art.hp,1)
   assert.ok(g.blueArtReload>=0&&g.redArtReload>=0)
  }
  assert.ok(moves>=1,`RO ${sector+1} must never strand its gun`)
 }
})
test('RO-04: touch drag, command, reload, redirection and snapshot continue the same physical evacuation',()=>{
 const state=make(),g=state.sectors[3].game,gun=g.blueArt,view:BattleViewport={x:0,y:0,width:232,height:464,side:'blue'},target={col:9,row:15}
 const gesture=beginBattleGesture(g,1,battleCellCenter({col:gun.x,row:gun.y},view),view)!
 moveBattleGesture(gesture,battleCellCenter(target,view),view)
 g.blueArtReload=8;gun.hp=1;gun.redeployTimer=3;gun.suppressed=true
 const cmd=battalionPointerCommand(g,'blue',3,gesture,target,true,100)!
 assert.deepEqual(cmd,{type:'artillery',sector:3,to:target});assert.equal(applyBrigadeCommand(state,{side:'blue',sector:3},cmd),null)
 updateGameState(g,.15,{baseRegeneration:false});assert.ok(gun.x>2);assert.ok(g.blueArtReload>0)
 assert.equal(moveArtillery(g,'blue',0,19),true,'redirect before arriving or reloading')
 assert.ok(validBrigadeSnapshot(JSON.parse(JSON.stringify(state)),state.config))
 const restored=structuredClone(g);mechanic1.hydrateSnapshot!(restored,mechanic1.createSnapshot!(g),'blue')
 for(let i=0;i<600&&gun.moving;i++){updateGameState(g,.05,{baseRegeneration:false});updateGameState(restored,.05,{baseRegeneration:false})}
 assert.deepEqual([gun.x,gun.y],[0,19]);assert.deepEqual(restored.blueArt,g.blueArt)
})
test('physical river barriers still reject impossible orders without spending reload or turning a move into fire',()=>{
 const state=make(),g=state.sectors[5].game,before=g.redArtReload
 assert.equal(isArtilleryMoveCell('red',4,0,g.match.mapId),false)
 assert.equal(moveArtillery(g,'red',0,0),false,'river divides the rear band')
 assert.equal(g.redArt.moving,false);assert.equal(g.redArtReload,before);assert.equal(g.projectiles.length,0)
 assert.equal(moveArtillery(g,'red',9,3),true,'the same riverbank has a real evacuation route')
})
test('old brigade rules and recordings retain their restricted corridor',()=>{
 const state=createBrigade({count:9,seed:42,difficulty:'exam',officers:'people',terrainRules:2},true),g=state.sectors[3].game
 assert.equal(g.match.artilleryMobility,undefined);assert.equal(moveArtillery(g,'blue',9,19),false)
})

test('an observed gun evacuates only after infantry contact clears, then disappears into fog',()=>{
 const g=make().sectors[3].game,gun=g.blueArt
 g.blueBases.forEach(b=>b.troops=0);g.redBases.forEach(b=>b.troops=0)
 g.outposts=[{id:'raider',side:'red',x:1,y:18,troops:40,ready:true,range:2,size:2,level:2,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false}]
 updateGameState(g,.05,{baseRegeneration:false,artilleryObjective:false})
 assert.equal(gun.suppressed,true);assert.equal(gun.visible,true)
 g.blueArtReload=8
 assert.equal(moveArtillery(g,'blue',9,19),false,'ground capture pins the gun')
 // A retreating observer has left physical contact; reload and redeployment
 // must not prevent the now legal evacuation.
 g.outposts[0].x=0;g.outposts[0].y=16
 updateGameState(g,.05,{baseRegeneration:false,artilleryObjective:false})
 assert.ok(gun.redeployTimer>0)
 assert.equal(moveArtillery(g,'blue',9,19),true)
 let ticks=0;while(gun.moving&&ticks++<1800)updateGameState(g,.05,{baseRegeneration:false,artilleryObjective:false})
 assert.deepEqual([gun.x,gun.y],[9,19]);assert.ok(gun.hp>0)
 assert.ok(g.outposts.some(p=>p.id==='raider'&&p.troops>0),'the observer is still alive')
 assert.equal(gun.visible,false,'the opponent loses the current gun position after it leaves observation')
})
