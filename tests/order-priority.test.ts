import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,applyBrigadeCommand} from '../src/game/brigade/model'
import {tickBattalion} from '../src/game/brigade/battalion-ai'
import {operationProgress} from '../src/game/brigade/operations'
import {operationTemplate,directOperationOrders} from '../shared/operations.mjs'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
function fixture(){
 const s=createBrigade({count:3,seed:42,difficulty:'basic',officers:'ai'}),sec=s.sectors[0]
 sec.game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',42)})
 const g=sec.game;g.blueBases.forEach(b=>b.troops=0);g.redBases.forEach(b=>b.troops=0)
 g.outposts.push({id:'squad',side:'blue',x:5,y:15,troops:40,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 sec.operations={blue:{...operationTemplate(),id:'standing-plan',issuedAt:1,rows:[9,10],coveragePercent:80,squadMin:7,squadMax:15}}
 return {s,sec,g}
}
test('a retreat holds its destination even when an older multi-cell operation is active',()=>{
 const {s,sec,g}=fixture()
 assert.equal(applyBrigadeCommand(s,{side:'blue',sector:-1},{type:'order',sector:0,kind:'retreat',from:{col:5,row:10},to:{col:5,row:15},percent:100}),null)
 for(let i=0;i<600;i++){tickBattalion(s,0,'blue');updateGameState(g,.05,{baseRegeneration:false});s.time=g.time}
 assert.equal(g.columns.filter(c=>c.side==='blue').length,0)
 assert.equal(g.outposts.find(p=>p.id==='squad')?.troops,40)
 assert.ok(sec.operations?.blue,'standing plan is retained for explicit resumption')
})
test('a new defense boundary invalidates cached operation reachability',()=>{
 const {s,sec}=fixture();const initial=operationProgress(sec,'blue')!;assert.equal(initial.reachable,16)
 assert.equal(applyBrigadeCommand(s,{side:'blue',sector:-1},{type:'order',sector:0,kind:'defend',from:{col:0,row:12},to:{col:9,row:12},percent:100}),null)
 const current=operationProgress(sec,'blue')!;assert.equal(current.reachable,0);assert.equal(current.blocked,16)
 assert.equal(applyBrigadeCommand(s,{side:'blue',sector:-1},{type:'clear',sector:0,kind:'defend'}),null)
 assert.equal(operationProgress(sec,'blue')!.reachable,16)
})
test('a named commander in the group chat cannot become a brigade-wide numeric order',()=>{
 const p=emptyBriefing()
 p.operations={'1':{...operationTemplate(),id:'personal',intent:'test',issuedAt:1,squadMin:12,squadMax:18}}
 for(const address of ['Сокол,','РО-02:']){
  const orders=directOperationOrders(address+' занять 80% рядов 10–11','group',p)
  assert.equal(orders.length,1);assert.equal(orders[0].district,1);assert.equal(orders[0].operation.squadMin,12)
 }
 assert.deepEqual(directOperationOrders('Комбату Соколу занять 80% рядов 10–11','group',p),[])
 p.officers={'1':{name:'Альфа',avatar:1}}
 assert.equal(directOperationOrders('Альфа, принимай решение каждые 0,7 секунды','group',p)[0].district,1)
 assert.deepEqual(directOperationOrders('Сравни с районом 2. Сокол, занять 80% рядов 10–11','group',emptyBriefing()),[])
 assert.equal(directOperationOrders('Всем занять 80% рядов 10–11','group',p)[0].district,-1)
})
