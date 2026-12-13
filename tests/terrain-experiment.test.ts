import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {experimentalConfig,experimental,groupProfile,concealedSmallGroup,knownForce,fieldCanObserveCell,FIELD_SPEED,GUN_FIELD_SPEED,markEncounter,markAttacked,fieldTraversal,fieldPath,pathSeconds,updateFieldIntel,knownContacts,localDetection,canEngage,markFiring,reportedTroops} from '../src/core/mechanics/mechanic1/terrain-experiment'
import {updateGameState,deployTroops,fireArtillery,moveArtillery,isGroundPositionInContact,canSideObserveCell} from '../src/core/mechanics/mechanic1/update'
import {handleTap,handleDrag,onDragMove} from '../src/core/mechanics/mechanic1/input'
import {createGameSnapshot,hydrateGameSnapshot,isValidGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {getMapCell,getTraversalInfo} from '../src/core/maps/terrain'
import {CONFIG} from '../src/core/mechanics/mechanic1/config'
import {getMapDefinition} from '../src/core/maps/catalog'
import {captureReplayFrame} from '../src/game/replayFrame'
import {normalizeReplayRecording} from '../src/game/runtimeValidation'
import {replayFrameStateHash} from '../src/game/replayChunks'
import {enemyObservation} from '../src/game/enemy/planner'
import {enemyDefaults} from '../src/core/enemy-ai'
import type {GameState,Outpost} from '../src/core/mechanics/mechanic1/game-types'

const game=()=>initGameState('blue',{match:experimentalConfig(createMatchConfig('ravines-v1','blue',721))})
const post=(id:string,side:'blue'|'red',x:number,y:number,extra:Partial<Outpost>={}):Outpost=>({id,side,x,y,troops:7,ready:true,level:1,size:1,range:1,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false,...extra})
function scan(s:GameState,seconds:number){for(let t=0;t<seconds*4;t++){s.time+=.25;updateFieldIntel(s)}}
function advance(s:GameState,seconds:number){for(let t=0;t<seconds*20;t++)updateGameState(s,.05)}

test('all new maps enable terrain rules; historical matches remain unchanged',()=>{
  for(const map of ['flat-v1','valley-v1','highlands-v1','mining-v1','floodplain-v1','ravines-v1'] as const){
    const current=createMatchConfig(map,'blue',1)
    assert.equal(experimental(initGameState('blue',{match:current})),true)
    assert.equal(experimental(initGameState('blue',{match:{...current,terrainRules:undefined}})),false)
  }
})

test('reports freeze last known location and strength; they expire without hidden tracking',()=>{
  const s=game(),observer=post('observer','red',1,8,{posture:'observe'}),target=post('target','blue',2,8,{posture:'normal',troops:60})
  s.outposts=[observer,target];scan(s,12)
  const report=knownContacts(s,'red').find(c=>c.key==='target');assert.ok(report)
  const before=structuredClone(report);target.x=9;target.y=15;target.troops=900
  assert.deepEqual(knownContacts(s,'red').find(c=>c.key==='target'),before)
  scan(s,18)
  assert.equal(knownContacts(s,'red').some(c=>c.key==='target'),false)
})

test('bot and staff planner consume the same stored coordinates, never a hidden live target',()=>{
  const s=game(),target=post('secret','blue',8,15,{troops:600})
  s.outposts=[target];s.fieldIntel!.contacts=[{side:'red',key:target.id,observerId:'red-base-3',x:2,y:11,kind:'troops',estimate:30,confidence:'confirmed',observedAt:1,deliveredAt:1.6}]
  const bot=createBotCtx(),shots=[]
  for(let t=2;t<=8;t++){s.time=t;s.tick=t*20;shots.push(...updateBot(s,bot,{holdPosition:true,allowedSourceIds:new Set()}).filter(a=>a.type==='artillery'))}
  assert.ok(shots.length>0)
  assert.ok(shots.every(a=>a.payload.toX===2&&a.payload.toY===11))
  assert.match(s.projectiles[0].evidence!,/Последняя известная позиция/)
  const observed=enemyObservation(s,0,enemyDefaults('basic'),'red',false)
  assert.deepEqual(observed.visible,[{x:2,y:11,troops:30}])
  target.x=7;target.troops=1000
  assert.deepEqual(enemyObservation(s,0,enemyDefaults('basic'),'red',false).visible,observed.visible)
})

test('deployment derives its route and capabilities from the dispatched size without a mode order',()=>{
  const s=game(),p=post('source','blue',1,8,{troops:28})
  s.outposts=[p];s.troopPercent=25;handleTap(s,{col:1,row:8})
  onDragMove(s,{col:1,row:8},{col:2,row:8});const preview=structuredClone(s.dragPath)
  const move=handleDrag(s,{col:1,row:8},{col:2,row:8});assert.equal(move?.payload.posture,undefined)
  assert.equal(s.columns[0].troops,7);assert.equal(s.columns[0].posture,undefined)
  assert.deepEqual(s.columns[0].path,preview)
  advance(s,10)
  const arrived=s.outposts.find(p=>p.side==='blue'&&p.x===2&&p.y===8);assert.ok(arrived)
  assert.equal(arrived.posture,undefined);assert.ok(groupProfile(arrived.troops).concealment>groupProfile(p.troops).concealment)
})

test('physical encounter survives column-to-outpost conversion and begins combat',()=>{
  const s=game();s.outposts=[post('start','blue',1,5),post('hidden','red',2,5)]
  assert.ok(deployTroops(s,1,5,2,5,'blue',100,undefined,undefined,undefined,'stealth'))
  for(let i=0;i<400&&!s.outposts.some(p=>p.side==='blue');i++)updateGameState(s,.05)
  const friendly=s.outposts.find(p=>p.side==='blue');assert.ok(friendly)
  assert.equal(friendly.posture,undefined)
  assert.equal(isGroundPositionInContact(s,friendly),true)
  advance(s,1)
  assert.ok(s.stats.casualties.blue+s.stats.casualties.red>0)
})

test('moving gun cannot tunnel through a hidden group on a long frame',()=>{
  const s=game();s.blueArt.x=6;s.blueArt.y=19
  s.outposts=[post('ambush','red',7,19)]
  assert.equal(concealedSmallGroup(s,s.outposts[0]),true)
  assert.ok(moveArtillery(s,'blue',8,19))
  updateGameState(s,20)
  assert.ok(s.blueArt.x<7)
  assert.equal(s.blueArt.suppressed,true)
})

test('gun finishes a terrain segment at its own speed after passing the half-cell point',()=>{
  const s=game()
  const x=[0,1,2,3,4,5,6,7].find(x=>{
    const a=fieldTraversal('ravines-v1',{col:x,row:19},{col:x+1,row:19},20,true)
    const b=fieldTraversal('ravines-v1',{col:x+1,row:19},{col:x+2,row:19},20,true)
    return a.passable&&Math.abs(a.speedMultiplier-b.speedMultiplier)>.05
  });assert.notEqual(x,undefined)
  s.blueArt.x=x!+.6;s.blueArt.y=19;s.blueArt.moving=true;s.blueArt.targetX=x!+1;s.blueArt.targetY=19
  const speed=fieldTraversal('ravines-v1',{col:x!,row:19},{col:x!+1,row:19},20,true).speedMultiplier
  updateGameState(s,.05)
  assert.ok(Math.abs(s.blueArt.x-(x!+.6+GUN_FIELD_SPEED*speed*.05))<1e-8)
  advance(s,10)
  assert.equal(s.blueArt.x,x!+1);assert.equal(s.blueArt.moving,false)
})

test('pilot snapshots preserve observation and discovery deterministically',()=>{
  const left=game();left.outposts=[post('red-observer','red',1,8,{posture:'observe'}),post('blue-target','blue',2,8,{posture:'normal',troops:30})]
  advance(left,2)
  const saved=createGameSnapshot(left);assert.equal(isValidGameSnapshot(saved),true)
  const right=game();assert.equal(hydrateGameSnapshot(right,JSON.parse(JSON.stringify(saved)),'blue'),true)
  advance(left,3);advance(right,3)
  assert.deepEqual(createGameSnapshot(left),createGameSnapshot(right))
  saved.fieldIntel!.contacts.push({side:'red',key:'bad',observerId:'bad',x:NaN,y:0,estimate:7,kind:'troops',confidence:'confirmed',observedAt:0,deliveredAt:1})
  assert.equal(isValidGameSnapshot(saved),false)
})

test('replay keeps the terrain marker even with no reports and preserves report hashes',()=>{
  const s=game();s.time=3;s.gameTime=3;s.tick=60
  s.outposts=[post('observer','red',1,8),post('target','blue',2,8,{troops:30})];updateFieldIntel(s)
  const frame=captureReplayFrame(s);frame.stateHash=replayFrameStateHash(frame)
  const recording={revision:2,authoritative:true,mapId:'ravines-v1',tickMs:50,durationSeconds:3,blueNickname:'Blue',redNickname:'Red',frames:[frame],events:[]}
  const restored=normalizeReplayRecording(recording);assert.ok(restored)
  assert.deepEqual(restored.frames[0].intel,frame.intel);assert.equal(restored.frames[0].stateHash,frame.stateHash)
  const empty=structuredClone(recording);empty.frames[0].intel={revision:1,presentation:'units',contacts:[]}
  delete (empty.frames[0].intel as {contacts?:unknown}).contacts
  assert.deepEqual(normalizeReplayRecording(empty)?.frames[0].intel,{revision:1,presentation:'units',contacts:[]})
  delete empty.frames[0].intel.presentation
  assert.deepEqual(normalizeReplayRecording(empty)?.frames[0].intel,{revision:1,contacts:[]})
})

test('blind coordinate fire is labelled and cannot reveal hidden casualty numbers',()=>{
  const s=game();s.outposts=[post('unseen','red',2,11,{troops:60})]
  assert.equal(fireArtillery(s,'blue',2,11),true)
  assert.match(s.projectiles[0].evidence!,/донесения нет/)
  for(let i=0;i<120;i++){updateGameState(s,.05);assert.ok(s.damageNumbers.every(d=>!d.visibleTo.includes('blue')))}
  assert.ok(s.outposts[0].troops<60)
})

test('reinforcements and losses change capabilities without retaining a cached role',()=>{
  const s=game(),p=post('scout','blue',1,8),reinforcement=post('support','blue',1,7,{troops:20})
  s.outposts=[p,reinforcement]
  assert.ok(deployTroops(s,1,7,1,8,'blue',100))
  advance(s,15)
  assert.equal(p.troops,27);assert.equal(p.range,2);assert.equal(groupProfile(p.troops).concealment,0)
  p.troops=6;updateGameState(s,.05)
  assert.equal(p.range,1);assert.ok(groupProfile(p.troops).concealment>0)
})


test('v1 covered small group retains the historical observation picture',()=>{
  const s=game();s.match.terrainRules=1
  const hidden=post('hidden','blue',2,8),observer=post('observer','red',1,8,{troops:60,range:3})
  s.outposts=[hidden,observer]
  assert.notEqual(getMapCell('ravines-v1',2,8).layers.concealment,'none')
  const legacy={...s,match:{...s.match,terrainRules:undefined}}
  for(let y=0;y<20;y++)for(let x=0;x<10;x++){
    assert.equal(canSideObserveCell(s,'blue',x,y),canSideObserveCell(legacy,'blue',x,y))
    assert.equal(fieldCanObserveCell(s,'blue',x,y),canSideObserveCell(legacy,'blue',x,y))
  }
  scan(s,120)
  assert.equal(concealedSmallGroup(s,hidden),true)
  assert.equal(knownForce(s,'red',hidden),false)
  assert.equal(localDetection(s,observer,hidden),false)
  assert.equal(canEngage(s,observer,hidden),false)
  assert.equal(isGroundPositionInContact(s,hidden),false)
  assert.equal(reportedTroops(s,'red').some(t=>t.id==='hidden'),false)
  assert.equal(knownForce(s,'blue',observer),true)
  assert.equal(knownContacts(s,'blue').find(c=>c.key==='observer')?.estimate,60)
})

test('ordinary troops are visible immediately, including to a disconnected scout',()=>{
  const s=game(),scout=post('scout','blue',2,8,{connected:false}),target=post('enemy','red',1,8,{troops:23})
  s.outposts=[scout,target];updateFieldIntel(s)
  assert.equal(knownForce(s,'blue',target),true)
  assert.equal(localDetection(s,scout,target),true)
  const report=knownContacts(s,'blue').find(c=>c.key==='enemy')
  assert.ok(report);assert.equal(report.estimate,23);assert.equal(report.deliveredAt,s.time)
  assert.equal(knownForce(s,'red',scout),false)
})

test('small groups on open ground and colocated fragments use ordinary visibility',()=>{
  const s=game(),terrain=getMapDefinition('ravines-v1').cells.map((c,i)=>({...c,col:i%10,row:Math.floor(i/10)})).find(c=>c.layers.passable&&c.layers.concealment==='none'&&c.visual?.relief!=='gully')!
  assert.ok(terrain)
  const hidden=post('hidden','blue',2,8);s.outposts=[hidden]
  assert.equal(concealedSmallGroup(s,hidden),true)
  hidden.x=terrain.col;hidden.y=terrain.row
  assert.equal(concealedSmallGroup(s,hidden),false)
  hidden.x=2;hidden.y=8;s.outposts.push(post('fragment','blue',2,8))
  assert.equal(concealedSmallGroup(s,hidden),false)
})

test('interception reveals a scout persistently at that position, not merely for a firing timeout',()=>{
  const s=game(),scout=post('scout','red',2,8),attacker=post('attacker','blue',1,8,{troops:20})
  s.outposts=[scout,attacker];scan(s,5)
  assert.equal(knownForce(s,'blue',scout),false)
  assert.ok(deployTroops(s,1,8,2,8,'blue',100))
  assert.equal(knownForce(s,'blue',scout),false,'issuing an order is not entering a cell')
  advance(s,1.5)
  assert.ok(s.fieldIntel!.revealed?.some(r=>r.key==='scout'))
  assert.equal(knownForce(s,'blue',scout),true)
  assert.ok(s.stats.casualties.red+s.stats.casualties.blue>0)
  scan(s,10)
  assert.equal(concealedSmallGroup(s,scout),false)
  const snapshot=createGameSnapshot(s);assert.equal(isValidGameSnapshot(snapshot),true)
  const restored=game();assert.equal(hydrateGameSnapshot(restored,snapshot,'blue'),true)
  assert.deepEqual(restored.fieldIntel!.revealed,s.fieldIntel!.revealed)
})

test('covered moving scouts stay hidden until they actually cross an opposing occupied square',()=>{
  const s=game();s.outposts=[post('source','blue',2,8),post('watch','red',1,8,{troops:60,range:3})]
  assert.ok(deployTroops(s,2,8,2,9,'blue',100))
  updateGameState(s,.05)
  assert.ok(s.columns[0]&&!s.columns[0].arrived)
  assert.equal(concealedSmallGroup(s,s.columns[0]),true)
  assert.equal(knownForce(s,'red',s.columns[0]),false)
})

test('base pace is restored; additional slowdown is confined to difficult terrain',()=>{
  assert.equal(FIELD_SPEED,CONFIG.troopSpeed);assert.equal(FIELD_SPEED,2.5)
  assert.equal(GUN_FIELD_SPEED,1.5)
  let ordinary=0,difficult=0,smallAdvantages=0
  const m=getMapDefinition('ravines-v1')
  for(let y=0;y<20;y++)for(let x=0;x<10;x++)for(const [dx,dy] of [[1,0],[0,1]]){
    if(x+dx>9||y+dy>19)continue
    const a={col:x,row:y},b={col:x+dx,row:y+dy},old=getTraversalInfo(m.id,a,b),large=fieldTraversal(m.id,a,b,20),small=fieldTraversal(m.id,a,b,7)
    if(!old.passable)continue
    const from=getMapCell(m.id,x,y),to=getMapCell(m.id,b.col,b.row)
    const road=from.layers.road==='road'&&to.layers.road==='road'
    const hard=to.layers.surface==='waterlogged'||to.layers.structures==='ruins'||(to.composition?.forest??0)>.55||to.visual?.relief==='gully'
    if(road||!hard){assert.equal(large.speedMultiplier,old.speedMultiplier);assert.equal(small.speedMultiplier,old.speedMultiplier);ordinary++}
    else {difficult++;assert.ok(large.speedMultiplier<=old.speedMultiplier);if(small.speedMultiplier>large.speedMultiplier)smallAdvantages++}
  }
  assert.ok(ordinary>difficult);assert.ok(difficult>0);assert.ok(smallAdvantages>0)
  const path=fieldPath(m.id,{col:1,row:5},{col:8,row:14},7);assert.ok(path)
  assert.ok(pathSeconds(m.id,path,7)<20)
})

test('an ordinary movement segment matches the original engine speed exactly',()=>{
  const s=game(),m=getMapDefinition('ravines-v1')
  const source=m.cells.map((c,i)=>({...c,col:i%10,row:Math.floor(i/10)})).find(c=>c.row>=5&&c.row<=14&&c.col<9&&getTraversalInfo(m.id,c,{col:c.col+1,row:c.row}).passable&&fieldTraversal(m.id,c,{col:c.col+1,row:c.row}).speedMultiplier===getTraversalInfo(m.id,c,{col:c.col+1,row:c.row}).speedMultiplier)!
  assert.ok(source)
  s.outposts=[post('source','blue',source.col,source.row,{troops:20})]
  const original=structuredClone(s);original.match.terrainRules=undefined;delete original.fieldIntel
  assert.ok(deployTroops(s,source.col,source.row,source.col+1,source.row,'blue',100))
  assert.ok(deployTroops(original,source.col,source.row,source.col+1,source.row,'blue',100))
  updateGameState(s,.05);updateGameState(original,.05)
  assert.equal(s.columns[0].x,original.columns[0].x);assert.equal(s.columns[0].y,original.columns[0].y)
})

test('replay records ordinary markers without revealing hidden groups or stale positions',()=>{
  const s=game(),hidden=post('hidden','red',2,8),own=post('own','blue',1,8),visible=post('visible','red',1,9,{troops:30})
  s.outposts=[hidden,own,visible];updateFieldIntel(s)
  s.fieldIntel!.contacts.push({side:'blue',key:'hidden',observerId:'own',x:2,y:8,kind:'troops',estimate:7,confidence:'confirmed',observedAt:0,deliveredAt:0})
  const frame=captureReplayFrame(s)
  assert.equal(frame.intel?.presentation,'units')
  assert.equal(frame.intel?.contacts.some(c=>c.side==='blue'&&c.key==='hidden'),false)
  assert.equal(frame.intel?.contacts.some(c=>c.side==='blue'&&c.key==='visible'),true)
})


test('base third-ring fire still requires the original observation condition',()=>{
  let checked=0
  for(let y=0;y<20;y++)for(let x=0;x<10;x++){
    const s=game(),distance=Math.min(...s.blueBases.map(b=>Math.max(Math.abs(b.x-x),Math.abs(b.y-y))))
    if(distance!==3||!getMapCell('ravines-v1',x,y).layers.passable)continue
    s.outposts=[post('target','red',x,y,{troops:20,ready:false,buildTimer:99,buildDuration:99})]
    if(canSideObserveCell(s,'blue',x,y))continue
    updateGameState(s,.05,{baseRegeneration:false})
    assert.equal(s.outposts[0].troops,20,`unseen third-ring cell ${x},${y}`)
    checked++
  }
  assert.ok(checked>0)
})
