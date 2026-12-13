import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBrigade } from '../src/game/brigade/model'
import { brigadeArtilleryTotals } from '../src/game/brigade/artillery-hud'
import { ensureBrigadeArtillery, applyBrigadeArtilleryCommand } from '../src/game/brigade/artillery'

const make=()=>createBrigade({count:3,seed:731,difficulty:'basic',officers:'people'})

test('front counters sum every own battalion before rounding and keep brigade damage separate',()=>{
 const state=make(),art=ensureBrigadeArtillery(state)
 art.sides.blue.troopCasualties=12.8;art.sides.blue.confirmedTroopCasualties=2
 art.sides.red.troopCasualties=99
 state.sectors.forEach((sector,i)=>{sector.game.stats.artillery!.blue.troopCasualties=[1.4,2.4,3.4][i];sector.game.stats.artillery!.red.troopCasualties=10})
 assert.deepEqual(brigadeArtilleryTotals(state,'blue'),{brigade:12,battalions:7})
 assert.deepEqual(brigadeArtilleryTotals(state,'red'),{brigade:99,battalions:30})
 assert.deepEqual(brigadeArtilleryTotals(JSON.parse(JSON.stringify(state)),'blue'),{brigade:12,battalions:7})
})

test('actual brigade impact increments only the brigade counter and a retry never adds it twice',()=>{
 const state=make(),game=state.sectors[1].game,target=game.redBases[0]
 target.troops=100
 const command={type:'brigade-fire' as const,sector:1,mode:'precision' as const,to:{col:target.x,row:target.y},shot:1,commandId:'hud-test-shot'}
 const before=brigadeArtilleryTotals(state,'blue')
 assert.equal(applyBrigadeArtilleryCommand(state,{side:'blue',sector:-1},command),null)
 const after=brigadeArtilleryTotals(state,'blue')
 assert.ok(after.brigade>before.brigade)
 assert.equal(after.battalions,before.battalions)
 applyBrigadeArtilleryCommand(state,{side:'blue',sector:-1},command)
 assert.deepEqual(brigadeArtilleryTotals(state,'blue'),after)
})

test('old snapshots without artillery statistics show zero without modifying saved state',()=>{
 const state=make();delete state.brigadeArtillery
 state.sectors.forEach(sector=>{delete sector.game.stats.artillery})
 const before=JSON.stringify(state)
 assert.deepEqual(brigadeArtilleryTotals(state,'blue'),{brigade:0,battalions:0})
 assert.equal(JSON.stringify(state),before)
})
