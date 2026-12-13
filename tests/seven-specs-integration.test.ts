import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade,applyBrigadeCommand,tickBrigade,type BrigadeState} from '../src/game/brigade/model'
import {createGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {validBrigadeSnapshot} from '../server/brigade.mjs'
import {brigadeArtilleryReadyIn} from '../src/game/brigade/artillery'
const physics=(s:BrigadeState)=>({time:s.time,tick:s.tick,winner:s.winner,reserve:s.reserve,convoys:s.convoys,battery:s.brigadeArtillery,sectors:s.sectors.map(sec=>createGameSnapshot(sec.game))})
test('current brigade survives JSON reconnect with concurrent supply and a spent strategic battery',()=>{
 const s=createBrigade({count:3,seed:1018,difficulty:'basic',officers:'people'})
 const human=new Set(s.sectors.flatMap((_,i)=>[`blue:${i}`,`red:${i}`])),seat={side:'blue' as const,sector:-1}
 assert.equal(s.config.terrainRules,2);assert.equal(s.config.logisticsRules,1)
 for(const sec of s.sectors)for(const base of [...sec.game.blueBases,...sec.game.redBases])base.troops=10
 assert.equal(applyBrigadeCommand(s,seat,{type:'reinforce',from:1,to:1,amount:30}),null)
 const fire={type:'brigade-fire' as const,sector:1,to:{col:5,row:9},mode:'cross' as const,shot:1,commandId:'integration-shot-0001'}
 assert.equal(applyBrigadeCommand(s,seat,fire),null)
 for(let i=0;i<160;i++)tickBrigade(s,.05,human,[])
 assert.ok(brigadeArtilleryReadyIn(s,'blue')>0)
 const restored=JSON.parse(JSON.stringify(s)) as BrigadeState
 assert.equal(validBrigadeSnapshot(restored,s.config),true)
 assert.ok(applyBrigadeCommand(restored,seat,fire))
 assert.equal(restored.brigadeArtillery!.sides.blue.shotsFired,1)
 const continuation=Math.ceil((s.convoys[0].duration+16-s.time)/.05)
 for(let i=0;i<continuation;i++){tickBrigade(s,.05,human,[]);tickBrigade(restored,.05,human,[])}
 assert.equal(validBrigadeSnapshot(restored,s.config),true)
 assert.deepEqual(JSON.parse(JSON.stringify(physics(restored))),JSON.parse(JSON.stringify(physics(s))))
 assert.ok(restored.sectors[1].game.blueBases.some(base=>base.troops>10))
 assert.equal(brigadeArtilleryReadyIn(restored,'blue'),0)
})
test('historical brigade retains its original rule markers and no automatic strategic battery',()=>{
 const s=createBrigade({count:3,seed:1018,difficulty:'basic',officers:'ai',terrainRules:1},true)
 assert.equal(s.config.terrainRules,1);assert.equal(s.config.logisticsRules,undefined);assert.equal(s.brigadeArtillery,undefined)
 assert.ok(s.sectors.every(sec=>sec.game.match.terrainRules===1&&sec.game.match.logisticsRules===undefined))
 assert.equal(validBrigadeSnapshot(JSON.parse(JSON.stringify(s)),s.config),true)
})
test('first strategic strike after reconnect proportionally reduces an already selected transfer cohort',()=>{
 const original=createBrigade({count:3,seed:1018,difficulty:'basic',officers:'people'})
 original.sectors[1].game.outposts.push({id:'partial-transfer',side:'red',x:4,y:10,troops:100,level:4,range:4,size:4,ready:true,buildTimer:0,buildDuration:3,connected:true,withdrawalLocked:false})
 original.transfers=[{id:101,side:'red',sector:1,kind:'transfer',target:2,cohort:{'partial-transfer':50},amount:50,paused:true}]
 const restored=JSON.parse(JSON.stringify(original)) as BrigadeState
 assert.equal(applyBrigadeCommand(restored,{side:'blue',sector:-1},{type:'brigade-fire',sector:1,to:{col:4,row:10},mode:'precision',shot:1,commandId:'restored-cohort-shot-01'}),null)
 const survivor=restored.sectors[1].game.outposts.find(p=>p.id==='partial-transfer')!
 assert.ok(survivor.troops<100)
 assert.ok(Math.abs(restored.transfers![0].cohort['partial-transfer']-survivor.troops*.5)<1e-8)
})
