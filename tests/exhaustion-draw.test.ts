import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {enableTrainingLimits,exhaustedGroundBattle} from '../src/core/mechanics/mechanic1/battle-limits'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {createGameSnapshot,isValidGameSnapshot,hydrateGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {parseRoomResult} from '../src/firebase/roomValidation'
import {createTournament,tournamentFixtures,startTournamentBout,advanceTournamentBout,validBout,advanceTournament} from '../src/game/academy/benchmarks'
import {championshipTable} from '../src/game/academy/championship'
import {academyChampionshipMarkup} from '../src/ui/academyChampionship'
import {championshipMessage} from '../server/institution-messages'
import {COMMANDERS,type CommanderId} from '../src/game/academy/domain'
import {enemyDefaults,type EnemyTuning} from '../src/core/enemy-ai'
import {deterministicHash} from '../src/core/deterministic'
import {createBrigade,tickBrigade} from '../src/game/brigade/model'
import {registryRecord} from '../server/player-registry.mjs'
import {buildFirebaseExhaustionRules} from '../scripts/build-firebase-exhaustion-rules.mjs'
import {treeValid} from './firebase-rules-harness'
import {checkpointFirebasePayload} from '../src/firebase/checkpointPayload'
import {createFirebaseMatchConfig} from '../src/firebase/terrainConfig'
import {isReplayLoadMetadataWithinLimits} from '../src/game/replayChunks'

const empty=(g:any)=>{for(const p of [...g.blueBases,...g.redBases])p.troops=0;g.outposts=[];g.columns=[];g.projectiles=[]}
const duel=()=>{const g=initGameState('blue',{match:createMatchConfig('mining-v1','blue',123)});enableTrainingLimits(g);empty(g);g.battleBudget!.used={blue:300,red:300};return g}

test('exhaustion ends a long saved battle with two surviving guns and survives network/result snapshots',()=>{
 const g=duel();g.time=40200;g.gameTime=40200;g.tick=804000
 updateGameState(g,.05)
 assert.equal(g.phase,'ended');assert.equal(g.winner,'draw');assert.equal(g.endReason,'exhausted')
 assert.ok(g.blueArt.hp>0&&g.redArt.hp>0)
 const snapshot=createGameSnapshot(g);assert.equal(isValidGameSnapshot(snapshot),true)
 const restored=duel();assert.equal(hydrateGameSnapshot(restored,JSON.parse(JSON.stringify(snapshot)),'red'),true)
 const before=JSON.stringify(restored);updateGameState(restored,1);assert.equal(JSON.stringify(restored),before)
 const result={winner:'draw',reason:'exhausted',tick:g.tick,finishedAt:1800000000000}
 assert.deepEqual(parseRoomResult(result),result)
 const row=registryRecord({id:'DRAWTEST',outcome:'draw',reason:'exhausted',finishedAt:1800000000000,ownLosses:400,enemyLosses:400},'online',1800000000000)
 assert.equal(row.outcome,'draw');assert.equal(row.enemyGunsNeutralized,0)
})

test('one surviving fractional soldier, pending reinforcement or unlimited budget forbids exhaustion draw',()=>{
 for(const side of ['blue','red'] as const){
  const pending=duel();pending.battleBudget!.used[side]=299;updateGameState(pending,.05);assert.equal(pending.phase,'playing')
  const base=duel();(side==='blue'?base.blueBases:base.redBases)[0].troops=.01;updateGameState(base,.05);assert.equal(base.phase,'playing')
  const column=duel();column.columns.push({side,troops:.01,arrived:false} as any);assert.equal(exhaustedGroundBattle(column),false)
  const position=duel();position.outposts.push({side,troops:.01} as any);assert.equal(exhaustedGroundBattle(position),false)
 }
 const unlimited=duel();delete unlimited.match.battleLimits;delete unlimited.battleBudget;updateGameState(unlimited,.05);assert.equal(unlimited.phase,'playing')
})

test('artillery destruction retains priority and completed historical matches remain unchanged',()=>{
 for(const both of [false,true]){const g=duel();g.blueArt.hp=0;if(both)g.redArt.hp=0;updateGameState(g,.05);assert.equal(g.endReason,both?'simultaneous':'destroyed');assert.equal(g.winner,both?'draw':'red')}
 const old=duel();old.phase='ended';old.winner='blue';old.endReason='captured';const before=JSON.stringify(old);updateGameState(old,.05);assert.equal(JSON.stringify(old),before)
})

test('online exhaustion is gated until the additive Firebase schema can persist its result and history',()=>{
 const g=duel();updateGameState(g,.05,{exhaustionDraw:false});assert.equal(g.phase,'playing')
 updateGameState(g,.05,{exhaustionDraw:true});assert.equal(g.endReason,'exhausted')
 const original=JSON.parse(readFileSync('database.rules.json','utf8')),candidate=buildFirebaseExhaustionRules(original)
 assert.deepEqual(JSON.parse(readFileSync('rules/database.exhaustion.rules.json','utf8')),candidate)
 assert.deepEqual(buildFirebaseExhaustionRules(candidate),candidate,'migration is idempotent')
 const old=original.rules,next=candidate.rules,match=createFirebaseMatchConfig('flat-v1','blue',false,123),root={rooms:{ABCD:{config:match}}}
 const now=Date.now(),result={winner:'draw',reason:'exhausted',tick:804000,finishedAt:now,summary:{authoritative:true,mapId:'flat-v1',durationSeconds:40200,blueLosses:400,redLosses:400,blueNickname:'Синие',redNickname:'Красные',replayAvailable:false}}
 assert.equal(treeValid(old.rooms.$roomId.result,result,null,root),false)
 assert.equal(treeValid(next.rooms.$roomId.result,result,null,root),true)
 assert.equal(treeValid(next.rooms.$roomId.result,{...result,winner:'blue'},null,root),false)
 assert.equal(next.rooms.$roomId.result['.write'],old.rooms.$roomId.result['.write'],'only the canonical host may finish a room')
 const record={id:'DRAWTEST',roomCode:'ABCD',side:'blue',opponentName:'Красные',mapId:'flat-v1',outcome:'draw',reason:'exhausted',ownLosses:400,enemyLosses:400,durationSeconds:40200,finishedAt:now,replayAvailable:false}
 assert.equal(treeValid(next.profiles.$uid.records.$recordId,record,null,root,{$recordId:'DRAWTEST'}),true)
 assert.equal(treeValid(next.profiles.$uid.records.$recordId,{...record,outcome:'victory'},null,root,{$recordId:'DRAWTEST'}),false)
 const training={...record,id:'TRAIN-test',roomCode:'TRAIN-test',mode:'training'}
 assert.equal(treeValid(next.trainingJournal.$uid.$trainingId,training),true)
 assert.equal(next.trainingJournal.$uid.$trainingId['.write'],old.trainingJournal.$uid.$trainingId['.write'])
 const network=initGameState('blue',{match});enableTrainingLimits(network);empty(network);network.battleBudget!.used={blue:300,red:300};network.stats.casualties={blue:400,red:400};network.time=network.gameTime=40200;network.tick=804000;updateGameState(network,.05)
 const wire=checkpointFirebasePayload({tick:network.tick,lastMoveKey:null,lastSideSeq:{blue:0,red:0},state:createGameSnapshot(network),updatedAt:now},false)
 assert.equal(treeValid(next.rooms.$roomId.sync,wire,null,root),true)
 assert.equal(isReplayLoadMetadataWithinLimits({durationSeconds:40200,chunkCount:1,frameCount:2,eventCount:1},true),true)
 assert.equal(isReplayLoadMetadataWithinLimits({durationSeconds:40200,chunkCount:1000,frameCount:100000,eventCount:1},true),false,'long duration never removes memory/read limits')
 assert.deepEqual(next._capabilities.exhaustionDrawV1,{'.read':'auth != null','.write':false,'.validate':false})
})

test('resumed tournament records exhaustion evidence and awards each side exactly half a point',()=>{
 const profiles=Object.fromEntries(COMMANDERS.map(c=>[c.id,enemyDefaults('basic')])) as Record<CommanderId,EnemyTuning>
 const run=createTournament('basic',99,3),cp=startTournamentBout(tournamentFixtures(99,3)[0],profiles,'basic')
 empty(cp.game);cp.game.battleBudget!.used={blue:300,red:300};cp.game.stats.casualties={blue:400,red:400}
 cp.game.time=40200;cp.game.gameTime=40200;cp.ticks=cp.game.tick=804000
 const {integrity,visual,...body}=cp;void integrity;void visual;cp.integrity=deterministicHash(0x7c29,JSON.stringify(body))
 const resumed=advanceTournamentBout(JSON.parse(JSON.stringify(cp)),1),b=resumed.result!
 assert.equal(b.endReason,'exhausted');assert.equal(validBout(b,cp.fixture),true);assert.equal(b.visual?.outcome?.reason,'exhausted')
 run.checkpoint=cp;const finished=advanceTournament(run,profiles)
 assert.equal(finished.completed,1,finished.error);assert.equal(finished.checkpoint,undefined)
 const table=championshipTable(finished),rows=table.standings.filter(r=>r.played)
 assert.equal(rows.length,2);assert.ok(rows.every(r=>r.points===.5&&r.draws===1&&r.wins===0&&r.losses===0))
 assert.deepEqual(championshipTable(JSON.parse(JSON.stringify(finished))),table)
 const duplicate=structuredClone(finished);duplicate.results.push(b);assert.equal(championshipTable(duplicate).standings.reduce((n,r)=>n+r.points,0),1)
 for(const tamper of [(v:any)=>delete v.exhaustion,(v:any)=>v.exhaustion={},(v:any)=>v.battleBudget={},(v:any)=>v.battleBudget.used.blue=299,(v:any)=>v.blue.gunLost=1,(v:any)=>v.winner='blue']){
  const bad=structuredClone(b);tamper(bad);assert.equal(validBout(bad,cp.fixture),false)
  const badRun=structuredClone(finished);badRun.results=[bad];assert.equal(championshipTable(badRun).matches.length,0)
 }
 const html=academyChampionshipMarkup(finished,{busy:false,running:true,limit:10})
 assert.match(html,/Ничья · по 0,5 очка/);assert.match(html,/title="Ничьи"/);assert.match(html,/<strong>0,5<\/strong>/)
 assert.match(championshipMessage(finished,b,1800000000000).text,/0,5 очка/)
 assert.match(championshipMessage(finished,b,1800000000000).text,/Очки за бой: .+ — 0,5; .+ — 0,5\./)
})

test('brigade checks the entire front, rear reserve and convoys rather than ending an empty district',()=>{
 const make=()=>{const s=createBrigade({count:9,seed:71,difficulty:'basic',officers:'people'});s.sectors.forEach(sec=>empty(sec.game));s.reserve.blue.fill(0);s.reserve.red.fill(0);return s}
 const humans=new Set(Array.from({length:9},(_,i)=>['blue:'+i,'red:'+i]).flat())
 const live=make();live.sectors[8].game.redBases[0].troops=1;tickBrigade(live,.05,humans,[]);assert.equal(live.winner,null);assert.ok(live.sectors.every(sec=>sec.game.phase==='playing'))
 const reserve=make();reserve.reserve.blue[4]=1;tickBrigade(reserve,.05,humans,[]);assert.equal(reserve.winner,null)
 const convoy=make();convoy.convoys.push({id:1,side:'red',from:4,to:3,amount:1,kind:'rear',duration:100,elapsed:0,paused:true});tickBrigade(convoy,.05,humans,[]);assert.equal(convoy.winner,null)
 const finished=make();tickBrigade(finished,.05,humans,[]);assert.equal(finished.winner,'draw');assert.equal(finished.endReason,'exhausted');assert.equal(finished.recording?.endReason,'exhausted');assert.ok(finished.sectors.every(sec=>sec.game.endReason==='exhausted'))
})
