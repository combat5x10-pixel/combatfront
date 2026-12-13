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
test('reroute during neighbor crossing to brigade rear completes current physical entry then withdraws',()=>{
 const s=make();source(s,0,'a',9,16,30);const before=total(s);requestTransfer(s,'blue',0,'a','transfer',2,100);tickLogistics(s,.05)
 const task=s.transfers![0],c=s.convoys[0];run(s,1,{},false);const point=convoyPoint(c)
 assert.equal(rerouteTransfer(s,'blue',task.id,'withdraw',2),null);assert.deepEqual(convoyPoint(c),point)
 run(s,90);assert.equal(s.transfers!.length,0);assert.equal(s.convoys.length,0);assert.equal(total(s),before);assert.equal(s.reserve.blue[2],30)
})
test('cancel during neighboring crossing freezes current point and new destination resumes without duplication',()=>{
 const s=make();source(s,0,'a',9,16,30);const before=total(s);requestTransfer(s,'blue',0,'a','transfer',2,100);tickLogistics(s,.05)
 const task=s.transfers![0],c=s.convoys[0];run(s,1,{},false);const point=convoyPoint(c)
 assert.equal(cancelTransfer(s,'blue',task.id),null);run(s,10,{},false);assert.deepEqual(convoyPoint(c),point)
 assert.equal(rerouteTransfer(s,'blue',task.id,'transfer',0),null);assert.deepEqual(convoyPoint(c),point)
 run(s,90);assert.equal(s.transfers!.length,0);assert.equal(s.convoys.length,0);assert.equal(total(s),before);assert.equal(s.sectors[0].game.outposts.reduce((n,p)=>n+p.troops,0),30)
})
test('a new occupied entry after departure selects an alternate linked gate automatically',()=>{
 const s=make();source(s,0,'a',9,16,30);requestTransfer(s,'blue',0,'a','transfer',1,100);tickLogistics(s,.05);const c=s.convoys[0];s.sectors[1].game.outposts.push(post('enemy',0,16,10,'red'))
 for(let i=0;i<90;i++)tickLogistics(s,.05)
 assert.equal(c.amount,30);assert.notEqual(c.entry!.row,16);assert.equal(c.elapsed<4,true)
 s.sectors[1].game.outposts=[];run(s,10);assert.equal(s.convoys.length,0);assert.equal(s.transfers!.length,0);assert.equal(s.sectors[1].game.outposts.reduce((n,p)=>n+p.troops,0),30)
})
test('complete destruction removes the route and never drafts the retained source remainder',()=>{
 const s=make();source(s,0,'a',7,16,30);requestTransfer(s,'blue',0,'a','transfer',2,75);logisticsActionForBattalion(s,0,'blue');const g=s.sectors[0].game,col=g.columns[0]
 col.troops=0;emitTroopEvent(g,{type:'loss',id:col.id,before:22,after:0});g.columns=[];tickLogistics(s,.05)
 assert.equal(s.transfers!.length,0);assert.equal(s.convoys.length,0);assert.equal(g.outposts.find(p=>p.id==='a')?.troops,8)
})
