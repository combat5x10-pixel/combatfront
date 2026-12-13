import {deterministicHash} from '../../core/deterministic'
import {enemyDefaults,type EnemyTuning} from '../../core/enemy-ai'
import type {MapId} from '../../core/maps/types'
import {tuningFingerprint} from './domain'
import {VALIDATION_MAPS} from './map-tiers'

/** Elo is the non-game acceptance metric. score/losses/gun HP stay diagnostics. */
export const ELO_K=16,ELO_START=1500
/** Bounded performance for perfect series: a finite, reproducible rating. */
export const ELO_PERFORMANCE_SPAN=800
export type LadderOpponentId='ladder:basic'|'ladder:tactical'|'ladder:adaptive'|'ladder:exam'|'ladder:control'
export const LADDER_IDS:LadderOpponentId[]=['ladder:basic','ladder:tactical','ladder:adaptive','ladder:exam','ladder:control']
/** Fixed number of paired ladder bouts per acceptance: five opponents, both sides. */
export const LADDER_PAIRS=10
/** Decision floors for the ladder series (task 5 through the task-4 criterion):
 * mean paired outcome gain per bout and performance-Elo gain. */
export const ELO_REQUIRED_SCORE_GAIN=.05,ELO_MIN_GAIN=10
const TIMEOUT_REASONS=['exhausted','time-limit']
export const expectedScore=(rating:number,opponent:number)=>1/(1+10**((opponent-rating)/400))
export const boutScore=(winner:'blue'|'red'|'draw'|null|undefined,side:'blue'|'red')=>winner===side?1:winner==='draw'||!winner?.5:0
export interface RatingEntry {id:string;version:number;rating:number;played:number;frozen?:boolean;updatedAt:number}
const key=(entry:Pick<RatingEntry,'id'|'version'>)=>`${entry.id}@${entry.version}`
/** Frozen entries are ladder anchors: they never move, the other side still does. */
export function applyElo(table:Record<string,RatingEntry>,a:Pick<RatingEntry,'id'|'version'>,b:Pick<RatingEntry,'id'|'version'>,scoreA:number,now:number,k=ELO_K):void{
 if(!(scoreA===0||scoreA===.5||scoreA===1))throw new Error('Недопустимый результат боя для рейтинга')
 const ea=table[key(a)]??={id:a.id,version:a.version,rating:ELO_START,played:0,updatedAt:now},eb=table[key(b)]??={id:b.id,version:b.version,rating:ELO_START,played:0,updatedAt:now}
 const expected=expectedScore(ea.rating,eb.rating),ra=ea.rating,rb=eb.rating
 if(!ea.frozen){ea.rating=ra+k*(scoreA-expected);ea.played++;ea.updatedAt=now}
 if(!eb.frozen){eb.rating=rb+k*((1-scoreA)-(1-expected));eb.played++;eb.updatedAt=now}
}
/** Rating at which the expected total equals the observed total (bisection,
 * deterministic). A perfect or empty series is bounded by ±800 from the mean opponent. */
export function performanceRating(games:ReadonlyArray<{opponent:number;score:number}>):number{
 if(!games.length)return ELO_START
 const mean=games.reduce((n,g)=>n+g.opponent,0)/games.length,total=games.reduce((n,g)=>n+g.score,0)
 let lo=mean-ELO_PERFORMANCE_SPAN,hi=mean+ELO_PERFORMANCE_SPAN
 const f=(r:number)=>games.reduce((n,g)=>n+expectedScore(r,g.opponent),0)-total
 if(f(lo)>=0)return lo
 if(f(hi)<=0)return hi
 for(let i=0;i<60;i++){const mid=(lo+hi)/2;if(f(mid)<0)lo=mid;else hi=mid}
 return Math.round((lo+hi)/2*100)/100
}
export interface LadderOpponent {id:LadderOpponentId;fingerprint:string;rating:number;policy:EnemyTuning}
/** Five reference opponents. Frozen at a rules change; unchanged between acceptances. */
export interface FrozenLadder {revision:1;rulesVersion:string;frozenAt:number;calibrated:boolean;opponents:LadderOpponent[]}
export function freezeLadder(rulesVersion:string,control:EnemyTuning,ratings:Partial<Record<LadderOpponentId,number>>={},now=0):FrozenLadder{
 const policies:Record<LadderOpponentId,EnemyTuning>={'ladder:basic':enemyDefaults('basic'),'ladder:tactical':enemyDefaults('tactical'),'ladder:adaptive':enemyDefaults('adaptive'),'ladder:exam':enemyDefaults('exam'),'ladder:control':{...control}}
 const calibrated=LADDER_IDS.every(id=>Number.isFinite(ratings[id]))
 return {revision:1,rulesVersion,frozenAt:now,calibrated,opponents:LADDER_IDS.map(id=>({id,fingerprint:tuningFingerprint(policies[id]),rating:Math.round((calibrated?ratings[id]!:ELO_START)*100)/100,policy:policies[id]}))}
}
export const ladderFingerprint=(ladder:FrozenLadder)=>JSON.stringify([ladder.revision,ladder.rulesVersion,ladder.opponents.map(o=>[o.id,o.fingerprint,o.rating])])
export interface LadderFixture {index:number;opponent:number;side:'blue'|'red';mapId:MapId;seed:number}
/** Same fixtures for base and candidate: paired comparison on shared seeds. */
export function ladderFixtures(seed:number,pairs=LADDER_PAIRS,maps:readonly MapId[]=VALIDATION_MAPS):LadderFixture[]{
 return Array.from({length:pairs},(_,index)=>({index,opponent:Math.floor(index/2)%LADDER_IDS.length,side:index%2?'blue':'red',mapId:maps[(index+Math.floor(index/2))%maps.length],seed:deterministicHash(seed>>>0,'ladder',index)}))
}
export interface LadderOutcome {fixture:LadderFixture;winner:'blue'|'red'|'draw';endReason:string;seconds:number;score:number}
export interface LadderPair {before:LadderOutcome;after:LadderOutcome}
export interface LadderMeasurement {pairs:number;before:number;after:number;gain:number;differences:number[];families:Record<string,number[]>;meanSeconds:{before:number;after:number};timeouts:{before:number;after:number}}
/** Performance Elo of each side against the frozen ratings; the per-pair score
 * differences feed the same statistical criterion as task scores. */
export function measureLadder(rows:ReadonlyArray<LadderPair>,ladder:FrozenLadder):LadderMeasurement{
 const games=(side:'before'|'after')=>rows.map(r=>({opponent:ladder.opponents[r[side].fixture.opponent].rating,score:r[side].score}))
 const before=performanceRating(games('before')),after=performanceRating(games('after')),families:Record<string,number[]>={}
 for(const r of rows)(families[r.before.fixture.mapId]??=[]).push(r.after.score-r.before.score)
 const mean=(values:number[])=>values.reduce((a,b)=>a+b,0)/Math.max(1,values.length)
 return {pairs:rows.length,before,after,gain:Math.round((after-before)*100)/100,differences:rows.map(r=>r.after.score-r.before.score),families,
  // Degeneration diagnostics: rising duration and timeout share with rising Elo
  // means commanders learn to run the clock. Reported, never blocking.
  meanSeconds:{before:mean(rows.map(r=>r.before.seconds)),after:mean(rows.map(r=>r.after.seconds))},
  timeouts:{before:rows.filter(r=>TIMEOUT_REASONS.includes(r.before.endReason)).length/Math.max(1,rows.length),after:rows.filter(r=>TIMEOUT_REASONS.includes(r.after.endReason)).length/Math.max(1,rows.length)}}
}
