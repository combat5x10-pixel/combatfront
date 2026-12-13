import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {observeLogistics,logisticsActionForBattalion,tickLogistics} from '../src/game/brigade/logistics'
function post(id:string,x:number,y:number,troops:number){return {id,side:'blue' as const,x,y,troops,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:3,connected:true,withdrawalLocked:false}}
function make(){const s=createBrigade({count:3,seed:5,difficulty:'basic',officers:'ai'});for(const sec of s.sectors)for(const b of [...sec.game.blueBases,...sec.game.redBases])b.troops=0;return s}
const sum=(o:Record<string,number>)=>Object.values(o).reduce((a,b)=>a+b,0)
test('actual canonical deploy moves other reserved escort tags rather than dropping them during reconciliation',()=>{
 const s=make(),g=s.sectors[0].game;g.outposts.push(post('mixed',7,16,2),post('other',7,18,10))
 s.transfers=[{id:900,side:'blue',sector:0,kind:'transfer',target:1,amount:1,cohort:{mixed:.6,other:.6}},{id:901,side:'blue',sector:0,kind:'transfer',target:1,amount:1,cohort:{mixed:1.4}}]
 observeLogistics(s);assert.ok(logisticsActionForBattalion(s,0,'blue'));const column=g.columns[0]
 assert.ok(Math.abs(s.transfers[1].cohort[column.id]-.4)<1e-8);assert.equal(s.transfers[1].cohort.mixed,1)
 tickLogistics(s,.05);assert.ok(Math.abs(sum(s.transfers[1].cohort)-1.4)<1e-8)
})
test('canonical observer preserves 20 different task shares through exact mixed deployment',()=>{
 const s=make(),g=s.sectors[0].game;g.outposts.push(post('mixed',7,16,30))
 s.transfers=Array.from({length:20},(_,i)=>({id:900+i,side:'blue' as const,sector:0,kind:'transfer' as const,target:1,amount:1,cohort:{mixed:1+(i+1)/21}}))
 const before=s.transfers.map(t=>sum(t.cohort));observeLogistics(s);assert.ok(logisticsActionForBattalion(s,0,'blue'));tickLogistics(s,.05)
 for(const [i,t]of s.transfers.entries())assert.ok(Math.abs(sum(t.cohort)-before[i])<1e-8,`cohort ${t.id} lost share`)
 for(const entity of [...g.outposts,...g.columns])assert.ok(s.transfers.reduce((n,t)=>n+(t.cohort[entity.id]??0),0)<=entity.troops+1e-8)
})
