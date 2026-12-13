import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {startTournamentBout,enqueueTournamentDirectives,advanceTournamentBout,validateTournamentCheckpoint,checkpointIntegrity} from '../src/game/academy/benchmarks'
import {battleDirectiveControl,type BattleDirective} from '../src/game/academy/battle-directives'
const fixture={index:3,pair:3,leg:0 as const,seed:1592478599,mapId:'ravines-v1' as const,blue:'friendly:3' as const,red:'enemy:7' as const}
const directive=(kind:BattleDirective['kind']='attack',id='radio-1'):BattleDirective=>({id,commander:'enemy:7',fixtureIndex:3,kind,issuedAt:10,text:'Атакуй, развивай преимущество'})
const battle=()=>startTournamentBout(fixture,{},'exam')
test('side-bound radio instruction survives JSON and keeps initial policies/fingerprints',()=>{
 const before=battle(),after=enqueueTournamentDirectives(before,[directive()])
 assert.ok(!before.liveOrders);assert.equal(after.liveOrders?.[0].actions,0);assert.deepEqual(after.policies,before.policies);assert.deepEqual(after.bots,before.bots);assert.deepEqual(after.policyFingerprints,before.policyFingerprints)
 const restored=JSON.parse(JSON.stringify(after));validateTournamentCheckpoint(restored)
 const control=battleDirectiveControl(restored.liveOrders,'enemy:7','red',restored.policies.red,1)
 assert.equal(control.tuning?.aggression,85);assert.equal(control.tuning?.reservePercent,10);assert.deepEqual(battleDirectiveControl(restored.liveOrders,'friendly:3','blue',restored.policies.blue,1),{side:'blue'})
})
test('same message is idempotent; foreign identities and another match cannot acquire control',()=>{
 const first=enqueueTournamentDirectives(battle(),[directive()])
 assert.deepEqual(enqueueTournamentDirectives(first,[directive()]),first)
 assert.deepEqual(enqueueTournamentDirectives(first,[Object.fromEntries(Object.entries(directive()).reverse()) as unknown as BattleDirective]),first)
 for(const invalid of [{...directive(),commander:'enemy:4'},{...directive(),fixtureIndex:4},{...directive(),kind:'teleport'},{...directive(),target:{x:50,y:10}}])assert.throws(()=>enqueueTournamentDirectives(first,[invalid as BattleDirective]))
 assert.throws(()=>enqueueTournamentDirectives(first,[directive('defend')]),/другим содержанием/)
})
test('latest durable command replaces posture and cancellation restores base controls',()=>{
 const cp=enqueueTournamentDirectives(battle(),[directive('defend'),directive('attack','radio-2'),directive('autonomous','radio-3')])
 assert.deepEqual(battleDirectiveControl(cp.liveOrders,'enemy:7','red',cp.policies.red,1),{side:'red'})
 assert.equal(cp.liveOrders?.[2].appliedTick,1);assert.equal(cp.liveOrders?.[0].appliedTick,undefined)
})
test('engine actually issues moves under attack directive and records them separately from receipt',()=>{
 let cp=enqueueTournamentDirectives(battle(),[directive()])
 assert.equal(cp.liveOrders?.[0].firstActionTick,undefined)
 cp=advanceTournamentBout(cp,300).checkpoint
 const record=cp.liveOrders![0]
 assert.ok(record.appliedTick!>0);assert.ok(record.firstActionTick!>0);assert.ok(record.actions>0)
 assert.ok(record.firstActions?.some(a=>a.type==='deploy'));assert.ok(cp.game.columns.some(c=>c.side==='red')||cp.game.outposts.some(o=>o.side==='red'))
 assert.deepEqual(cp.bots.red.tuning,cp.policies.red);validateTournamentCheckpoint(cp)
})
test('explicit defense changes current game decisions instead of just the saved profile',()=>{
 const held=advanceTournamentBout(enqueueTournamentDirectives(battle(),[directive('defend')]),300).checkpoint
 const attack=advanceTournamentBout(enqueueTournamentDirectives(battle(),[directive('attack')]),300).checkpoint
 assert.notDeepEqual(held.game.columns,attack.game.columns)
 assert.deepEqual(held.policies,attack.policies);assert.deepEqual(held.policyFingerprints,attack.policyFingerprints)
})
test('audit corruption is rejected even if ordinary checkpoint hash is recomputed',()=>{
 const cp=enqueueTournamentDirectives(battle(),[directive()]);cp.liveOrders![0].commander='enemy:0';cp.integrity=checkpointIntegrity(cp);assert.throws(()=>validateTournamentCheckpoint(cp),/указания/)
})
