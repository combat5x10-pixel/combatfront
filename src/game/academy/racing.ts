import type {EnemyTuning} from '../../core/enemy-ai'
import {pairedSummary} from './acceptance-statistics'
import {ladderFingerprint} from './elo'
import {tuningFingerprint} from './domain'
import {advanceVerification,type VerificationCheckpoint} from './training'

/** Racing selection: nested seed prefixes 3 ⊂ 10 ⊂ 20 of the same frozen corpus.
 * Stages 1-2 only shorten the list; behavior changes only through full admission. */
export const RACE_STAGES=[3,10,20] as const
export const RACE_MAX_CANDIDATES=20,RACE_SELECTION_MAX=5,RACE_FINAL_MAX=2
export interface RaceEntry {index:number;label:string;patch:Partial<EnemyTuning>;checkpoint:VerificationCheckpoint;stage:0|1|2;eliminated?:{stage:0|1;mean:number;reason:string}}
export interface RaceCheckpoint {revision:1;stage:0|1|2;entries:RaceEntry[];workCredits:number;finalists?:number[]}
export function startRace(candidates:ReadonlyArray<{index:number;label:string;patch:Partial<EnemyTuning>}>,start:(patch:Partial<EnemyTuning>)=>VerificationCheckpoint):RaceCheckpoint{
 return {revision:1,stage:0,workCredits:0,entries:candidates.slice(0,RACE_MAX_CANDIDATES).map(c=>({index:c.index,label:c.label,patch:structuredClone(c.patch),checkpoint:start(c.patch),stage:0}))}
}
/** Paired task-score differences on the stage prefix: the first ten pairs are
 * training maps, so search never reads the validation decision set. */
export const stageDifferences=(entry:RaceEntry,stage:0|1|2)=>entry.checkpoint.rows.slice(0,RACE_STAGES[stage]).map(r=>r.after.score-r.before.score)
const live=(race:RaceCheckpoint)=>race.entries.filter(e=>!e.eliminated&&e.stage===race.stage)
/** Stage 0 keeps the best quarter (1..5); stage 1 keeps the best and, on a tie
 * within combined standard error, the runner-up as well — never more than two. */
export function selectRaceStage(race:RaceCheckpoint):RaceCheckpoint{
 const next=structuredClone(race),stage=next.stage
 if(stage===2)return next
 const ranked=live(next).map(e=>({e,s:pairedSummary(stageDifferences(e,stage))})).sort((a,b)=>b.s.mean-a.s.mean||a.e.index-b.e.index)
 const keep=stage===0?Math.max(1,Math.min(RACE_SELECTION_MAX,Math.ceil(ranked.length/4))):ranked.length&&ranked[1]&&ranked[0].s.mean-ranked[1].s.mean<=Math.hypot(ranked[0].s.se,ranked[1].s.se)?RACE_FINAL_MAX:1
 ranked.forEach(({e,s},i)=>{if(i<keep)e.stage=(stage+1) as 1|2;else e.eliminated={stage,mean:s.mean,reason:stage===0?'Отсев: вне лучшей четверти на трёх сидах.':'Отбор: уступает лучшему кандидату больше погрешности.'}})
 next.stage=(stage+1) as 1|2
 if(next.stage===2)next.finalists=next.entries.filter(e=>e.stage===2&&!e.eliminated).map(e=>e.index)
 return next
}
export const raceFinished=(race:RaceCheckpoint)=>race.stage===2
/** One durable slice: advance the first unfinished live entry to its stage
 * prefix with the race's credits; settle the stage when all entries reach it. */
export function advanceRace(input:RaceCheckpoint,options:{budgetMs?:number;maxNewScenarios?:number;useWorkCredits?:boolean}={},advance:typeof advanceVerification=advanceVerification):RaceCheckpoint{
 let race=structuredClone(input)
 for(let guard=0;guard<3&&!raceFinished(race);guard++){
  const limit=RACE_STAGES[race.stage],pending=live(race).find(e=>e.checkpoint.rows.length<limit)
  if(!pending){race=selectRaceStage(race);continue}
  const cp={...pending.checkpoint,workCredits:(pending.checkpoint.workCredits??0)+(options.useWorkCredits?race.workCredits:0)}
  const advanced=advance(cp,2,{...options,primaryLimit:limit})
  if(advanced.result)throw new Error('Ступень отбора не может выносить решение о поведении')
  race.workCredits=options.useWorkCredits?advanced.workCredits:race.workCredits;pending.checkpoint={...advanced,workCredits:0}
  if(pending.checkpoint.rows.length<limit)break
 }
 return race
}
/** Comparative cost in scenario pairs: racing n candidates vs. full admission of each. */
export function raceCost(candidates:number):{race:number;full:number;admitted:number}{
 const n=Math.min(RACE_MAX_CANDIDATES,candidates),selection=Math.max(1,Math.min(RACE_SELECTION_MAX,Math.ceil(n/4))),finals=Math.min(RACE_FINAL_MAX,selection)
 return {race:n*RACE_STAGES[0]+selection*(RACE_STAGES[1]-RACE_STAGES[0])+finals*(RACE_STAGES[2]-RACE_STAGES[1]),full:n*RACE_STAGES[2],admitted:finals}
}
/** Ladder results of an identical base, seed corpus and frozen ladder are reused. */
export function shareLadderBaseline(target:VerificationCheckpoint,sources:ReadonlyArray<VerificationCheckpoint|undefined>):VerificationCheckpoint{
 if(target.suite!==5||!target.ladder)return target
 const key=JSON.stringify([tuningFingerprint(target.base),target.seeds,ladderFingerprint(target.ladder)])
 const donor=sources.find(cp=>cp&&cp!==target&&cp.suite===5&&cp.ladder&&(cp.ladderRows?.length??0)>(target.ladderBaseCache?.length??0)&&JSON.stringify([tuningFingerprint(cp.base),cp.seeds,ladderFingerprint(cp.ladder)])===key)
 return donor?{...target,ladderBaseCache:donor.ladderRows!.map(r=>structuredClone(r.before))}:target
}
