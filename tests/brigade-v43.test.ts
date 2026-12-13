import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,applyBrigadeCommand,tickBrigade} from '../src/game/brigade/model'
import {tickBattalion,defenseAssignments} from '../src/game/brigade/battalion-ai'
import {defenseBlocked,insideDefense} from '../src/game/brigade/defense'
import {reserveIntel} from '../src/game/brigade/reserve-intel'
import {rearAnchor,routeAlongRoads} from '../src/game/brigade/world'
import {emptyBriefing,applyBriefingMessage} from '../src/game/brigade/briefing'
import {moveArtillery,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {brigadeFrameAt,ensureBrigadeRecording,recordBrigadeStep} from '../src/game/brigade/debrief'
import {validBriefingProfile} from '../server/brigade.mjs'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
const make=()=>createBrigade({count:9,seed:101,difficulty:'basic',officers:'ai'})
const post=(id:string,side:'blue'|'red',x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,ready:true,connected:true,level:2,range:2,size:2,buildTimer:0,buildDuration:1,withdrawalLocked:false})
test('all bases retain four squares on own third/fourth ranks and artillery stays behind them',()=>{
 const s=make();for(const sec of s.sectors)for(const side of ['blue','red'] as const){const g=sec.game,b=side==='blue'?g.blueBases:g.redBases,a=side==='blue'?g.blueArt:g.redArt
  assert.equal(new Set(b.map(b=>`${b.x},${b.y}`)).size,4)
  assert.ok(b.every(b=>b.x>=2&&b.x<=7&&[2,3].includes(side==='blue'?19-b.y:b.y)))
  assert.ok(b.every(b=>side==='blue'?a.y-b.y>=2:b.y-a.y>=2))
  // Spawn remains behind the bases; movement is now governed by terrain, not their column span.
 }
})
test('no-orders AI builds defense without crossing midfield on all front sizes',()=>{
 for(const count of [3,5,7,9] as const){const s=createBrigade({count,seed:42,difficulty:'basic',officers:'ai'});for(let t=0;t<600;t++)tickBrigade(s,.05,new Set(),[])
  for(const sec of s.sectors){assert.ok(sec.game.columns.every(c=>c.side==='blue'?c.ty>=10:c.ty<=9));assert.ok(sec.game.blueBases.some(b=>b.troops>=5));assert.ok(sec.game.redBases.some(b=>b.troops>=5))}
 }
})
test('red line is an area limit, supports tight defense and rejects conflicting attacks',()=>{
 const s=make(),sec=s.sectors[0],order={type:'order' as const,sector:0,kind:'defend' as const,from:{col:1,row:16},to:{col:8,row:16},percent:100}
 assert.equal(applyBrigadeCommand(s,{side:'blue',sector:-1},order),null)
 const plan=defenseAssignments(sec,'blue');assert.ok(plan.length);assert.ok(plan.every(p=>p.cell.row>=16))
 assert.ok(defenseBlocked(sec.orders.blue.defend,'blue').has('4,15'))
 assert.match(applyBrigadeCommand(s,{side:'blue',sector:-1},{...order,kind:'attack',to:{col:5,row:9}})!,/красным/)
})
test('yellow attack detaches engaged troops once and retains the covering group',()=>{
 const s=make(),sec=s.sectors[0],g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)});sec.game=g;[...g.blueBases,...g.redBases].forEach(b=>b.troops=0)
 g.outposts.push(post('cover','blue',5,12,100),post('enemy','red',5,11,50))
 sec.orders.blue.attack={kind:'attack',from:{col:5,row:12},to:{col:7,row:10},at:1,percent:50};g.time=3;tickBattalion(s,0,'blue')
 assert.equal(g.columns.reduce((n,c)=>n+c.troops,0),50);assert.equal(g.outposts.find(p=>p.id==='cover')!.troops,50);assert.ok(g.outposts.find(p=>p.id==='cover')!.withdrawalLocked)
 g.time=6;tickBattalion(s,0,'blue');assert.equal(g.outposts.find(p=>p.id==='cover')!.troops,50)
})
test('reserve symbols honor all thresholds and the current transfer leg',()=>{
 for(const [amount,stage] of [[1,3],[99,3],[100,4],[249,4],[250,5],[500,5]]){const s=make();s.reserve.red.fill(0);s.convoys=[{id:99,side:'red',from:0,to:1,final:2,amount,kind:'neighbor',elapsed:.8,duration:1,route:[{x:.95,y:.1},{x:.95,y:.2}]}]
  assert.equal(reserveIntel(s,1,'blue')[0].stage,stage);assert.equal(reserveIntel(s,2,'blue')[0].stage,0)
 }
 const s=make();s.reserve.red.fill(0);s.convoys=[{id:1,side:'red',from:4,to:4,amount:99,kind:'reinforce',elapsed:0,duration:10,route:[{x:1.2,y:.5},{x:.9,y:.5}]}];assert.equal(reserveIntel(s,4,'blue')[0].stage,1);s.convoys[0].paused=true;assert.equal(reserveIntel(s,4,'blue')[0].stage,2)
})
test('opponent reserves begin east of the fields and use their own rear road',()=>{
 for(let i=0;i<9;i++){assert.ok(rearAnchor(i,9,'red').x>1);const r=routeAlongRoads({kind:'rear',index:i,side:'red'},{kind:'district',index:i,side:'red'});assert.ok(r[0].x>1);assert.ok(r.every(p=>p.x>.8))}
})
test('briefing group settings and personal maps bind to canonical district on smaller fronts',()=>{
 const p=emptyBriefing();applyBriefingMessage(p,'group','резерв 30%');applyBriefingMessage(p,'4','атака 25%');applyBriefingMessage(p,'4','Оборона',{district:4,strokes:[{kind:'defend',points:[{x:.1,y:.6},{x:.8,y:.6}]}]})
 assert.equal(validBriefingProfile(p),true)
 for(const count of [3,5,7,9] as const){const s=createBrigade({count,seed:1,difficulty:'basic',officers:'ai',briefings:{blue:p}}),mid=(count-1)/2;assert.equal(s.sectors[mid].doctrine!.blue!.attackPercent,25);assert.equal(s.sectors[mid].doctrine!.blue!.reservePercent,30);assert.ok(s.sectors[mid].orders.blue.defend);assert.equal(s.sectors[0].doctrine!.blue!.attackPercent,50)}
})
test('a marked green area targets its center and unknown text does not change doctrine',()=>{
 const p=emptyBriefing(),before=structuredClone(p.group);applyBriefingMessage(p,'group','непонятная произвольная установка');assert.deepEqual(p.group,before)
 applyBriefingMessage(p,'4','сбор',{district:4,strokes:[{kind:'reserve',points:[{x:.2,y:.6},{x:.6,y:.6},{x:.6,y:.8},{x:.2,y:.8},{x:.2,y:.6}]}]})
 assert.deepEqual(p.plans['4'].reserve!.to,{col:4,row:14})
})
test('dense recording preserves a short movement and interpolates the same unit',()=>{
 const s=make();delete s.recording;const g=s.sectors[0].game;g.columns.push({id:'stable',side:'blue',x:5,y:14,tx:5,ty:13,troops:12,arrived:false,path:[{col:5,row:14},{col:5,row:13}],pathIndex:1,terrainExposure:1,connected:true,engagement:null,disengagingFromContactIds:[]});const r=ensureBrigadeRecording(s)
 s.time=.1;g.columns[0].y=13.8;recordBrigadeStep(s)
 const f=brigadeFrameAt(r,.05)!,i=f.forceIds![0].indexOf(r.entityIds!['0:stable']);assert.ok(Math.abs(f.forces[0][i][3]-1390)<.1)
 assert.equal(r.droppedFrames,0);assert.equal(r.sampleInterval,.1)
})
test('new red boundary returns an outside group to the permitted area',()=>{
 const s=make(),sec=s.sectors[0];sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',1)});const g=sec.game;[...g.blueBases,...g.redBases].forEach(b=>b.troops=0);g.outposts.push(post('outside','blue',5,10,30));sec.orders.blue.defend={kind:'defend',from:{col:1,row:16},to:{col:8,row:16},percent:100,at:0}
 g.time=3;tickBattalion(s,0,'blue');assert.ok(g.columns.length);assert.ok(insideDefense(sec.orders.blue.defend,{col:g.columns[0].tx,row:g.columns[0].ty},'blue'));for(let i=0;i<500;i++)updateGameState(g,.05,{baseRegeneration:false});assert.ok(g.outposts.some(p=>p.side==='blue'&&p.y>=16))
})
