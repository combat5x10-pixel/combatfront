import {deterministicHash} from '../../core/deterministic'
import type {EnemyTuning} from '../../core/enemy-ai'
import {startTournamentBout,advanceTournamentBout,type TournamentBoutCheckpoint} from './benchmarks'
import {ACADEMY_DIFFICULTY,ACADEMY_RULES,tuningFingerprint,type BehaviorVersion,type CommanderId} from './domain'
import {LADDER_IDS,boutScore,performanceRating,type FrozenLadder,type LadderOutcome} from './elo'
import {HOLDOUT_EVERY_LESSONS,HOLDOUT_MAPS} from './map-tiers'

/** Closed test on maps never shown to search or admission: the promoted version
 * and its untrained personal baseline play the same fixtures against the frozen
 * ladder. The result is history, never an input to candidate selection. */
export const HOLDOUT_PAIRS=10
export interface HoldoutTest {elo:number;winRate:number;at:number;baselineElo:number;pairs:number;passed:boolean;rulesVersion:string;maps:string[]}
export interface HoldoutRun {revision:1;id:string;commander:CommanderId;difficulty:'exam';version:number;rulesVersion:string;seed:number;ladder:FrozenLadder;policies:{baseline:EnemyTuning;version:EnemyTuning};fingerprints:{baseline:string;version:string};results:Array<{side:'baseline'|'version';outcome:LadderOutcome}>;active?:{index:number;side:'baseline'|'version';battle:TournamentBoutCheckpoint};startedAt:number}
export const holdoutFixtures=(seed:number)=>Array.from({length:HOLDOUT_PAIRS},(_,index)=>({index,opponent:index%LADDER_IDS.length,side:(Math.floor(index/LADDER_IDS.length)%2?'blue':'red') as 'blue'|'red',mapId:HOLDOUT_MAPS[index%HOLDOUT_MAPS.length],seed:deterministicHash(seed>>>0,'holdout',index)}))
/** Every promotion under new rules (first version) and every N-th accepted lesson. */
export function holdoutDue(versions:readonly BehaviorVersion[]|undefined,version:BehaviorVersion):boolean{
 if(version.holdoutTest||version.rulesVersion!==ACADEMY_RULES||!version.verification.accepted)return false
 const current=(versions??[]).filter(v=>v.rulesVersion===ACADEMY_RULES&&v.verification.accepted)
 const n=current.indexOf(version)+1
 return n===1||n>0&&n%HOLDOUT_EVERY_LESSONS===0
}
export function startHoldout(commander:CommanderId,version:number,baseline:EnemyTuning,policy:EnemyTuning,ladder:FrozenLadder,now:number):HoldoutRun{
 return {revision:1,id:`holdout:${commander}:${version}:${ACADEMY_RULES}`,commander,difficulty:ACADEMY_DIFFICULTY,version,rulesVersion:ACADEMY_RULES,seed:deterministicHash(0x401d,commander,version),ladder:structuredClone(ladder),policies:{baseline:structuredClone(baseline),version:structuredClone(policy)},fingerprints:{baseline:tuningFingerprint(baseline),version:tuningFingerprint(policy)},results:[],startedAt:now}
}
const nextWork=(run:HoldoutRun)=>{const done=run.results.length;return done>=HOLDOUT_PAIRS*2?undefined:{index:Math.floor(done/2),side:(done%2?'version':'baseline') as 'baseline'|'version'}}
/** One bounded slice; the full engine checkpoint persists between requests. */
export function advanceHoldout(input:HoldoutRun,maxTicks=1200,budgetMs=1500):HoldoutRun{
 const run=structuredClone(input),fixtures=holdoutFixtures(run.seed),deadline=Date.now()+Math.max(1,budgetMs)
 let ticks=0
 while(ticks<maxTicks&&Date.now()<deadline){
  const work=run.active??nextWork(run);if(!work)break
  const f=fixtures[work.index],opponent=run.ladder.opponents[f.opponent].policy,policy=run.policies[work.side]
  const active=run.active??{...work,battle:startTournamentBout({index:f.index,pair:f.index,leg:0,seed:f.seed,mapId:f.mapId,blue:'friendly:0',red:'enemy:0'},{'friendly:0':f.side==='blue'?policy:opponent,'enemy:0':f.side==='red'?policy:opponent} as Parameters<typeof startTournamentBout>[1],ACADEMY_DIFFICULTY,2)}
  const before=active.battle.ticks,step=advanceTournamentBout(active.battle,Math.max(1,maxTicks-ticks),Math.max(1,deadline-Date.now()))
  ticks+=step.checkpoint.ticks-before;active.battle=step.checkpoint;run.active=active
  if(step.result){run.results.push({side:active.side,outcome:{fixture:f,winner:step.result.winner as LadderOutcome['winner'],endReason:step.result.endReason!,seconds:step.result.seconds,score:boutScore(step.result.winner,f.side)}});delete run.active}
 }
 return run
}
export const holdoutFinished=(run:HoldoutRun)=>run.results.length>=HOLDOUT_PAIRS*2&&!run.active
export function holdoutResult(run:HoldoutRun,now:number):HoldoutTest{
 const games=(side:'baseline'|'version')=>run.results.filter(r=>r.side===side).map(r=>({opponent:run.ladder.opponents[r.outcome.fixture.opponent].rating,score:r.outcome.score}))
 const elo=performanceRating(games('version')),baselineElo=performanceRating(games('baseline')),version=run.results.filter(r=>r.side==='version')
 return {elo,baselineElo,winRate:version.filter(r=>r.outcome.score===1).length/Math.max(1,version.length),at:now,pairs:version.length,passed:elo>=baselineElo,rulesVersion:run.rulesVersion,maps:[...new Set(version.map(r=>r.outcome.fixture.mapId))]}
}
/** A failed holdout never rolls back automatically; it marks the version
 * inapplicable until reviewed. History and the result stay readable. */
export function recordHoldout(version:BehaviorVersion,test:HoldoutTest):BehaviorVersion{
 return {...version,holdoutTest:test,...(test.passed?{}:{applicable:false})}
}
