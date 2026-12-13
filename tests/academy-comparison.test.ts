import test from 'node:test'
import assert from 'node:assert/strict'
import {battleComparisonContexts,comparableBattleGroups,type BattleComparisonContext} from '../src/game/academy/comparison'
import {recordBattleCareer} from '../src/game/academy/career'
import {emptyAcademy} from '../src/game/academy/domain'
import {memoryEpisode} from '../server/commander-memory.mjs'
const context:BattleComparisonContext={revision:1,mode:'battalion',mapId:'flat-v1',mapRevision:1,rulesRevision:3,protocolRevision:2,terrainRules:2,logisticsRules:1,side:'blue',difficulty:'exam',opponentId:'enemy:4',opponentPolicy:'fixed-policy'}
const observation=(i:number)=>({id:String(i),at:i+1,outcome:i<2?'defeat':'victory',losses:i<2?20:10,reportId:'r'+i,reportSource:'enemy-reports' as const,comparisonContext:{...context}})
test('requires four known matching contexts and never merges unknown historical rules or different opponents',()=>{
 const all=Array.from({length:4},(_,i)=>observation(i)),p=comparableBattleGroups(all)
 assert.equal(p.groups.length,1);assert.equal(p.groups[0].before.wins,0);assert.equal(p.groups[0].after.wins,2);assert.equal(p.groups[0].after.losses,10)
 assert.equal(comparableBattleGroups(all.slice(0,3)).groups.length,0)
 for(const field of ['mapId','side','opponentPolicy','difficulty']){const changed=structuredClone(all);(changed[3].comparisonContext as any)[field]='different';assert.equal(comparableBattleGroups(changed).groups.length,0)}
 const old=all.map(e=>({...e,comparisonContext:undefined}));assert.equal(comparableBattleGroups(old).groups.length,0);assert.equal(comparableBattleGroups(old).unavailable,4)
 assert.equal(comparableBattleGroups([...all,all[0]]).groups[0].before.count,2)
 assert.equal(comparableBattleGroups(all.map(e=>({...e,at:1}))).groups.length,0)
})
test('context comes from full saved replay, missing policy only excludes player-side comparison',()=>{
 const record:any={id:'own',mode:'training',academyCommanderId:'enemy:4',outcome:'victory',reason:'captured',durationSeconds:10,side:'blue',difficulty:'exam'}
 const replay:any={authoritative:true,mapId:'flat-v1',mapRevision:1,rulesRevision:3,protocolRevision:2,terrainRules:2,logisticsRules:1,frames:[{seconds:0},{seconds:10}]}
 let result=battleComparisonContexts(record,replay)!;assert.equal(result.player,undefined);assert.equal(result.commanders['enemy:4'].opponentId,'account-player')
 record.behaviorProvenance={commander:'enemy:4',executionFingerprint:'policy-1',projected:false}
 result=battleComparisonContexts(record,replay)!;assert.equal(result.player!.opponentPolicy,'policy-1');assert.equal(result.player!.rulesRevision,3)
 assert.equal(battleComparisonContexts(record,{...replay,recoveredFromSeconds:5}),undefined)
 assert.equal(battleComparisonContexts(record,{...replay,rulesRevision:undefined}),undefined)
 assert.equal(battleComparisonContexts({...record,mode:'online'},replay),undefined)
})
test('saved experience and career retain context idempotently without creating personal victories from AI records',()=>{
 const state=emptyAcademy(),report:any={id:'battle1',finishedAt:100,comparisonContexts:{player:context,commanders:{'enemy:4':{...context,side:'red',opponentId:'account-player',opponentPolicy:'human-decisions'}}},battle:{academyCommanderId:'enemy:4',outcome:'victory',reason:'captured',ownLosses:4,enemyLosses:20,difficulty:'exam'},tactical:{},enemyTactical:{}}
 const episode=memoryEpisode(report,'battalion');assert.equal(recordBattleCareer(state,episode),true);assert.equal(recordBattleCareer(state,episode),false)
 const restored=JSON.parse(JSON.stringify(state));assert.equal(restored.playerTrainingEvidence.length,1);assert.equal(restored.playerTrainingEvidence[0].comparisonContext.opponentPolicy,'fixed-policy');assert.equal(restored.playerTrainingEvidence[0].losses,4)
 assert.equal(restored.careerEvents[0].comparisonContext.opponentId,'account-player')
 const aiOnly=emptyAcademy();recordBattleCareer(aiOnly,{id:'ai',mode:'battalion',finishedAt:1,sides:{enemy:{4:{known:true,outcome:'victory',losses:1}}}});assert.equal(aiOnly.playerTrainingEvidence?.length,0)
})
