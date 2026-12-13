import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {emitTroopEvent} from '../src/core/mechanics/mechanic1/troop-events'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
import {observeLogistics,requestTransfer,cancelTransfer,rerouteTransfer,cancelConvoy,rerouteConvoy,tickLogistics,logisticsActionForBattalion,convoyPoint,protectedIds, type LogisticsState, type LogisticsOptions} from '../src/game/brigade/logistics'
function make():LogisticsState {
 const s=createBrigade({count:3,seed:5,difficulty:'basic',officers:'ai'}) as LogisticsState
 for(const sec of s.sectors){for(const base of [...sec.game.blueBases,...sec.game.redBases])base.troops=0;sec.game.blueArtReload=1e6;sec.game.redArtReload=1e6}
 observeLogistics(s);return s
}
function post(id:string,x:number,y:number,troops:number,side:'blue'|'red'='blue'):Outpost{return {id,side,x,y,troops,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:3,connected:true,withdrawalLocked:false}}
function source(s:LogisticsState,index:number,id:string,x:number,y:number,n:number){s.sectors[index].game.outposts.push(post(id,x,y,n));s.sectors[index].orders.blue.reserve={to:{col:x,row:y},radius:1.4}}
function total(s:LogisticsState){return s.reserve.blue.reduce((a,b)=>a+b,0)+s.convoys.filter(c=>c.side==='blue').reduce((n,c)=>n+c.amount,0)+s.sectors.reduce((n,sec)=>n+sec.game.blueBases.reduce((n,p)=>n+p.troops,0)+sec.game.outposts.filter(p=>p.side==='blue').reduce((n,p)=>n+p.troops,0)+sec.game.columns.filter(p=>p.side==='blue'&&!p.arrived).reduce((n,p)=>n+p.troops,0),0)}
function run(s:LogisticsState,seconds:number,opt:LogisticsOptions={},auto=true){let next=s.time;for(let i=0;i<seconds/.05;i++){s.time+=.05;if(auto&&s.time>=next){for(let j=0;j<s.sectors.length;j++)logisticsActionForBattalion(s,j,'blue',opt);next=s.time+1}for(const sec of s.sectors)updateGameState(sec.game,.05,{baseRegeneration:false});tickLogistics(s,.05,opt)}}
test('one order automatically crosses three districts and conserves every selected unit',()=>{
 const s=make();source(s,0,'a',7,16,30);const before=total(s)
 assert.equal(requestTransfer(s,'blue',0,'a','transfer',2,100),null);run(s,80)
 assert.equal(s.transfers!.length,0);assert.equal(s.convoys.length,0);assert.equal(s.sectors[2].game.outposts.reduce((n,p)=>n+p.troops,0),30);assert.equal(total(s),before)
})
test('opposite transfers and multiple jobs in one district progress without exclusive slots',()=>{
 const s=make();source(s,0,'a',7,16,30);source(s,2,'b',2,15,40);const before=total(s)
 assert.equal(requestTransfer(s,'blue',0,'a','transfer',2,100),null);assert.equal(requestTransfer(s,'blue',2,'b','transfer',0,100),null);run(s,120)
 assert.equal(s.transfers!.length,0);assert.equal(s.convoys.length,0);assert.equal(total(s),before);assert.equal(s.sectors[0].game.outposts.reduce((n,p)=>n+p.troops,0),40);assert.equal(s.sectors[2].game.outposts.reduce((n,p)=>n+p.troops,0),30)
})
test('two selected shares in one outpost remain exact and do not move the other share',()=>{
 const s=make();source(s,1,'a',5,15,40);const before=total(s)
 assert.equal(requestTransfer(s,'blue',1,'a','transfer',0,50),null);assert.equal(requestTransfer(s,'blue',1,'a','transfer',2,100),null)
 const [first,second]=s.transfers!;assert.equal(first.cohort.a,20);assert.equal(second.cohort.a,20)
 assert.ok(logisticsActionForBattalion(s,1,'blue'));const column=s.sectors[1].game.columns[0]
 assert.equal(first.cohort[column.id],20);assert.equal(second.cohort[column.id]??0,0);assert.equal(second.cohort.a,20)
 run(s,100);assert.equal(s.transfers!.length,0);assert.equal(total(s),before);assert.equal(s.sectors[0].game.outposts.reduce((n,p)=>n+p.troops,0),20);assert.equal(s.sectors[2].game.outposts.reduce((n,p)=>n+p.troops,0),20)
})
test('partial casualties reduce actual delivery without silently drafting unselected soldiers',()=>{
 const s=make();source(s,0,'a',7,16,30);const before=total(s)
 requestTransfer(s,'blue',0,'a','transfer',2,75);assert.equal(s.transfers![0].amount,22)
 logisticsActionForBattalion(s,0,'blue');const g=s.sectors[0].game,col=g.columns[0];assert.equal(col.troops,22)
 col.troops-=5;emitTroopEvent(g,{type:'loss',id:col.id,before:22,after:17});run(s,100)
 assert.equal(s.transfers!.length,0);assert.equal(s.sectors[0].game.outposts.find(p=>p.id==='a')?.troops,8);assert.equal(s.sectors[2].game.outposts.reduce((n,p)=>n+p.troops,0),17);assert.equal(total(s),before-5)
})
test('stopping preparation retains a selectable cohort that can be rerouted',()=>{
 const s=make();source(s,0,'a',7,16,30);const before=total(s);requestTransfer(s,'blue',0,'a','transfer',2,100)
 const id=s.transfers![0].id;assert.equal(cancelTransfer(s,'blue',id),null);assert.equal(protectedIds(s,0,'blue').size,1);run(s,10);assert.equal(total(s),before);assert.equal(s.sectors[0].game.outposts[0].troops,30);assert.equal(s.transfers![0].paused,true);assert.equal(rerouteTransfer(s,'blue',id,'withdraw',0),null);run(s,60);assert.equal(s.transfers!.length,0);assert.equal(s.reserve.blue[0],30);assert.equal(total(s),before)
})
test('cancel during road travel pauses at the exact point and reroute starts there',()=>{
 const s=make();s.convoys.push({id:500,side:'blue',from:0,to:2,amount:30,kind:'rear',elapsed:4,duration:12,route:[{x:0,y:0},{x:0,y:1},{x:1,y:1}]});const before=total(s),point=convoyPoint(s.convoys[0])
 assert.equal(cancelConvoy(s,'blue',500),null);run(s,10);assert.deepEqual(convoyPoint(s.convoys[0]),point)
 assert.equal(rerouteConvoy(s,'blue',500,'rear',1),null);assert.deepEqual(s.convoys[0].route![0],point);run(s,30);assert.equal(s.convoys.length,0);assert.equal(total(s),before)
})
test('blocked entry is cancellable and can be rerouted to brigade rear without permission',()=>{
 const s=make();source(s,0,'a',9,16,30);requestTransfer(s,'blue',0,'a','transfer',2,100);tickLogistics(s,.05);assert.equal(s.convoys.length,1)
 const task=s.transfers![0],c=s.convoys[0];for(const row of [14,15,16,17,18,19])s.sectors[1].game.outposts.push(post('enemy'+row,0,row,10,'red'))
 run(s,5,{},false);assert.equal(c.amount,30);assert.equal(task.waiting,'entry');const before=total(s)
 assert.equal(cancelTransfer(s,'blue',task.id),null);assert.equal(c.paused,true);assert.equal(rerouteConvoy(s,'blue',c.id,'rear',0),null);run(s,30,{},false);assert.equal(s.transfers!.length,0);assert.equal(s.convoys.length,0);assert.equal(total(s),before)
})
test('blocked preparation resumes automatically when a road gate opens',()=>{
 const s=make();source(s,0,'a',7,16,30);requestTransfer(s,'blue',0,'a','transfer',1,100)
 let blocked=true;const options:LogisticsOptions={pairedGate:()=>blocked?null:{exit:{col:9,row:16},entry:{col:0,row:16}}}
 run(s,3,options);assert.equal(s.transfers![0].waiting,'entry');blocked=false;run(s,50,options);assert.equal(s.transfers!.length,0);assert.equal(s.sectors[1].game.outposts.reduce((n,p)=>n+p.troops,0),30)
})
test('rerouting a moving field cohort to rear preserves troops and replaces the old destination',()=>{
 const s=make();source(s,0,'a',7,16,30);const before=total(s);requestTransfer(s,'blue',0,'a','transfer',2,100);logisticsActionForBattalion(s,0,'blue')
 assert.equal(rerouteTransfer(s,'blue',s.transfers![0].id,'withdraw',1),null);run(s,80);assert.equal(s.transfers!.length,0);assert.equal(s.convoys.length,0);assert.equal(s.reserve.blue[1],230);assert.equal(total(s),before)
})
test('legacy blocked jobs migrate once and clamp unselected shares',()=>{
 const s=make();source(s,0,'a',7,16,30);(s.sectors[0].logistics as any).blue={kind:'transfer',target:2,amount:22,exit:{col:9,row:16},cohort:{a:30}}
 observeLogistics(s);observeLogistics(s);assert.equal(s.transfers!.length,1);assert.equal(s.transfers![0].cohort.a,22);assert.equal((s.sectors[0].logistics as any).blue,undefined)
 run(s,90);assert.equal(s.sectors[2].game.outposts.reduce((n,p)=>n+p.troops,0),22);assert.equal(s.sectors[0].game.outposts.find(p=>p.id==='a')?.troops,8)
})
test('foreign commander cannot cancel or redirect another side task or convoy',()=>{
 const s=make();source(s,0,'a',9,16,30);requestTransfer(s,'blue',0,'a','transfer',2,100);const task=s.transfers![0];assert.ok(cancelTransfer(s,'red',task.id));assert.ok(rerouteTransfer(s,'red',task.id,'withdraw',0));tickLogistics(s,.05);const c=s.convoys[0];assert.ok(cancelConvoy(s,'red',c.id));assert.ok(rerouteConvoy(s,'red',c.id,'rear',0));assert.notEqual(c.paused,true)
})

test('fractional selected shares in larger physical groups consolidate without deadlock',()=>{
 const s=make();source(s,0,'a',7,16,10);source(s,0,'b',6,16,10);const before=total(s)
 s.transfers=[{id:900,side:'blue',sector:0,kind:'transfer',target:1,amount:1,cohort:{a:.6,b:.6}}]
 run(s,100);assert.equal(s.transfers.length,0);assert.equal(total(s),before)
 assert.equal(s.sectors[1].game.outposts.reduce((n,p)=>n+p.troops,0),1)
 assert.equal(s.sectors[0].game.outposts.reduce((n,p)=>n+p.troops,0),19)
})

test('reserve assembly ends on actual local departure for withdrawal and district transfer on either side',()=>{
 for(const side of ['blue','red'] as const)for(const kind of ['withdraw','transfer'] as const){
  const s=make(),sec=s.sectors[0],row=side==='blue'?16:3
  sec.game.outposts.push(post('assembled',7,row,35,side))
  sec.orders[side].reserve={to:{col:7,row},radius:1.4}
  assert.equal(requestTransfer(s,side,0,'assembled',kind,1,100),null)
  assert.ok(sec.orders[side].reserve,'queued command must retain the assembly')
  assert.ok(logisticsActionForBattalion(s,0,side))
  assert.equal(sec.orders[side].reserve,undefined)
  assert.equal(sec.game.columns.filter(c=>c.side===side&&!c.arrived).reduce((n,c)=>n+c.troops,0),35)
 }
})
test('blocked and paused departures retain assembly until movement really starts',()=>{
 const s=make();source(s,0,'a',7,16,35)
 assert.ok(requestTransfer(s,'blue',0,'a','transfer',0,100));assert.ok(s.sectors[0].orders.blue.reserve)
 assert.equal(requestTransfer(s,'blue',0,'a','transfer',1,100),null)
 assert.equal(logisticsActionForBattalion(s,0,'blue',{pairedGate:()=>null}),null)
 assert.ok(s.sectors[0].orders.blue.reserve)
 const task=s.transfers![0];cancelTransfer(s,'blue',task.id)
 assert.equal(logisticsActionForBattalion(s,0,'blue'),null);assert.ok(s.sectors[0].orders.blue.reserve)
 rerouteTransfer(s,'blue',task.id,'transfer',1)
 assert.ok(logisticsActionForBattalion(s,0,'blue'));assert.equal(s.sectors[0].orders.blue.reserve,undefined)
})
test('departure directly from a road gate completes assembly without a local infantry move',()=>{
 const s=make();source(s,0,'a',9,16,35)
 requestTransfer(s,'blue',0,'a','transfer',1,100)
 assert.equal(logisticsActionForBattalion(s,0,'blue'),null)
 tickLogistics(s,.05)
 assert.equal(s.convoys[0].amount,35);assert.equal(s.sectors[0].orders.blue.reserve,undefined)
})
test('saved pending transfers consume their own assembly but never a replacement order',()=>{
 for(const replacement of [false,true]){
  let s=make();source(s,0,'a',7,16,35);requestTransfer(s,'blue',0,'a','transfer',2,100)
  s=JSON.parse(JSON.stringify(s)) as LogisticsState
  if(replacement)s.sectors[0].orders.blue.reserve={to:{col:7,row:16},radius:1.4}
  const current=s.sectors[0].orders.blue.reserve
  assert.ok(logisticsActionForBattalion(s,0,'blue'))
  assert.equal(s.sectors[0].orders.blue.reserve,replacement?current:undefined)
  // Passing through another district must not consume its independent assembly.
  s.sectors[1].orders.blue.reserve={to:{col:0,row:16},radius:1.4}
  const intermediate=s.sectors[1].orders.blue.reserve
  run(s,100)
  assert.equal(s.sectors[1].orders.blue.reserve,intermediate)
 }
})
