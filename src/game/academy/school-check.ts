/** Academy check of a school lesson candidate (owner decision of 18 December
 * 2026: the Academy answers for the quality of lessons it spreads).
 *
 * A check is a controlled comparison on paired seeds: in every pair the same
 * learner (school snapshot + the candidate lesson at its proposed strength,
 * «on») and the same learner without it («off») meet the same opponent (the
 * school snapshot) on the same map, seed and side. Score: 1 win, ½ draw, 0 loss;
 * a battle still running at the horizon scores the learner's share of the
 * surviving strength. Violation: the doctrinal review (src/game/doctrine) marks
 * the candidate rule violated for the learner. The decision rule is
 * decideSchoolCheck (shared/ai-school.mjs).
 *
 * CPU: one check battle is simulated, recorded and reviewed in memory within
 * one Worker invocation (frames are never persisted: 300 kept frames weigh
 * ≈2.5 MB). Doctrine controllers cost several times the historical controller
 * per tick, so the horizon is short (AI_SCHOOL_CONFIG.horizonSeconds) and the
 * pump runs at most one battle per scheduled invocation. Tests pass a fake
 * bench; everything here is deterministic in the seed. */
import {AI_SCHOOL_CONFIG,mergeLessonLayers,normalizeSchoolMarks,type SchoolMarks} from '../../../shared/ai-school.mjs'
import {normalizeLessonSnapshot,worstMarks,type LessonRule,type LessonSnapshot} from '../../../shared/ai-lessons.mjs'
import {createMatchConfig} from '../../core/match'
import {initGameState} from '../../core/mechanics/mechanic1/init'
import {updateGameState} from '../../core/mechanics/mechanic1/update'
import {createBotCtx,updateBot,type BotCtx} from '../../core/mechanics/mechanic1/bot'
import {enableTrainingLimits} from '../../core/mechanics/mechanic1/battle-limits'
import {armyStrength} from '../../core/mechanics/mechanic1/army-strength'
import {DOCTRINES,isDoctrineId,type DoctrineId} from '../../core/mechanics/mechanic1/doctrine'
import {aiControllerSeed,applyMatchLessons,commanderDoctrine} from '../../core/mechanics/mechanic1/ai-match-rules'
import {createReplayTracker,observeReplayState,recordReplayCommand} from '../replayRecorder'
import {storeReplayFrame} from '../replayFrame'
import {aiFindings,fullDoctrineReview} from '../doctrine/lessons'
import {deterministicHash} from '../../core/deterministic'
import type {MapId} from '../../core/maps/types'
import type {Side} from '../../core/types'
import type {BattleRecord,ReplayFrame,ReplayRecording} from '../../types'

export const SCHOOL_CHECK_MAPS:readonly MapId[]=['flat-v1','valley-v1','mining-v1','ravines-v1']
export interface SchoolSeat {id:string;doctrine:DoctrineId;lessons:LessonSnapshot}
export interface SchoolBattleTask {kind:'check'|'survey';index:number;arm:'on'|'off'|'survey';seed:number;mapId:MapId;learnerSide:Side;learner:SchoolSeat;opponent:SchoolSeat;horizonSeconds:number}
export interface SchoolBattleResult {score:number;seconds:number;endReason:string|null;learnerMarks:SchoolMarks;opponentMarks:SchoolMarks}
/** A bench plays one task; the Worker uses playSchoolBattle, tests a deterministic fake. */
export type SchoolBench=(task:SchoolBattleTask)=>SchoolBattleResult
export interface SchoolCheckBattle {index:number;arm:'on'|'off';seed:number;score:number;violated:boolean;seconds:number}
export interface SchoolCheck {
  revision:1;id:string;rule:LessonRule;strength:number
  /** School revision and snapshot the comparison is made against. */
  schoolVersion:number;base:LessonSnapshot
  pairs:number;seedBase:number;horizonSeconds:number;startedAt:number
  battles:SchoolCheckBattle[]
}

export function createSchoolCheck(rule:LessonRule,strength:number,base:LessonSnapshot,schoolVersion:number,at:number,pairs=AI_SCHOOL_CONFIG.pairs,horizonSeconds=AI_SCHOOL_CONFIG.horizonSeconds):SchoolCheck {
  const b=normalizeLessonSnapshot(base);delete b[rule]
  return {revision:1,id:`school-check:${rule}:${schoolVersion}:${at}`,rule,strength,schoolVersion,base:b,pairs,seedBase:deterministicHash(at>>>0,'school-check',rule)%1_000_000+101,horizonSeconds,startedAt:at,battles:[]}
}
export function validSchoolCheck(v:unknown):v is SchoolCheck {
  const c=v as SchoolCheck
  return !!c&&typeof c==='object'&&c.revision===1&&typeof c.id==='string'&&typeof c.rule==='string'&&Number.isFinite(c.strength)&&Number.isSafeInteger(c.pairs)&&c.pairs>0&&c.pairs<=16
    &&Number.isSafeInteger(c.seedBase)&&Number.isFinite(c.horizonSeconds)&&c.horizonSeconds>0&&Array.isArray(c.battles)&&c.battles.length<=c.pairs*2
}

/** The next battle of a check: pairs in order, «on» then «off» on the same seed. */
export function nextCheckTask(check:SchoolCheck):SchoolBattleTask|null {
  const i=check.battles.length
  if(i>=check.pairs*2)return null
  const pair=Math.floor(i/2),arm=i%2?'off':'on',seed=(check.seedBase+pair*7919)>>>0
  const learner=arm==='on'?mergeLessonLayers(check.base,{[check.rule]:check.strength}):check.base
  return {kind:'check',index:i,arm,seed,mapId:SCHOOL_CHECK_MAPS[pair%SCHOOL_CHECK_MAPS.length],learnerSide:pair%2?'red':'blue',
    learner:{id:'school-learner',doctrine:DOCTRINES[pair%DOCTRINES.length],lessons:learner},
    opponent:{id:'school-control',doctrine:DOCTRINES[(pair+2)%DOCTRINES.length],lessons:check.base},horizonSeconds:check.horizonSeconds}
}
export function recordCheckBattle(check:SchoolCheck,task:SchoolBattleTask,result:SchoolBattleResult):SchoolCheck {
  if(task.kind!=='check'||task.index!==check.battles.length||task.arm==='survey')throw new Error('Бой проверки не по порядку')
  const mark=result.learnerMarks[check.rule]
  return {...check,battles:[...check.battles,{index:task.index,arm:task.arm,seed:task.seed,score:Math.max(0,Math.min(1,result.score)),violated:!!mark&&mark.startsWith('violated'),seconds:result.seconds}]}
}
export const checkDone=(check:SchoolCheck)=>check.battles.length>=check.pairs*2
/** Means over complete pairs only. */
export function summarizeCheck(check:SchoolCheck){
  const complete=Math.floor(check.battles.length/2),rows=check.battles.slice(0,complete*2)
  const mean=(arm:'on'|'off',f:(b:SchoolCheckBattle)=>number)=>{const xs=rows.filter(b=>b.arm===arm);return xs.length?xs.reduce((n,b)=>n+f(b),0)/xs.length:0}
  return {pairs:complete,scoreOn:mean('on',b=>b.score),scoreOff:mean('off',b=>b.score),violationsOn:mean('on',b=>b.violated?1:0),violationsOff:mean('off',b=>b.violated?1:0),strength:check.strength}
}

/** A survey battle: two Academy commanders with their merged lessons; the
 * review gives server evidence (and personal lessons) for both. */
export function surveyTask(commanders:readonly string[],lessonsOf:(id:string)=>LessonSnapshot,seed:number,horizonSeconds=AI_SCHOOL_CONFIG.horizonSeconds):SchoolBattleTask|null {
  if(commanders.length<2)return null
  const a=seed%commanders.length,b=(a+1+Math.floor(seed/commanders.length)%(commanders.length-1))%commanders.length
  const seat=(id:string):SchoolSeat=>({id,doctrine:commanderDoctrine(id)??DOCTRINES[seed%DOCTRINES.length],lessons:lessonsOf(id)})
  return {kind:'survey',index:0,arm:'survey',seed,mapId:SCHOOL_CHECK_MAPS[seed%SCHOOL_CHECK_MAPS.length],learnerSide:seed%2?'red':'blue',learner:seat(commanders[a]),opponent:seat(commanders[b]),horizonSeconds}
}

const other=(s:Side):Side=>s==='blue'?'red':'blue'
const seatBot=(seat:SchoolSeat):BotCtx=>applyMatchLessons(createBotCtx('exam',aiControllerSeed('school-check',2,isDoctrineId(seat.doctrine)?seat.doctrine:undefined)),seat.lessons,'school-check')
/** The real bench: simulate, record and review one battle in memory. */
export const playSchoolBattle:SchoolBench=task=>{
  const g=initGameState('blue',{match:createMatchConfig(task.mapId,'blue',task.seed)})
  enableTrainingLimits(g);g.stats.gameStartTime=0
  const learner=task.learnerSide,opp=other(learner)
  const bots={[learner]:seatBot(task.learner),[opp]:seatBot(task.opponent)} as Record<Side,BotCtx>
  const tracker=createReplayTracker(),frames:ReplayFrame[]=[]
  storeReplayFrame(frames,observeReplayState(tracker,g),true)
  const limit=Math.round(task.horizonSeconds*20)
  for(let tick=0;tick<limit&&g.phase==='playing';tick++){
    updateGameState(g,.05)
    for(const side of ['blue','red'] as const){
      if(g.phase!=='playing')break
      for(const a of updateBot(g,bots[side],{side})){const p=a.payload as Record<string,number>;recordReplayCommand(tracker,g,side,a,{col:Math.round(p.fromX??p.toX),row:Math.round(p.fromY??p.toY)},{col:Math.round(p.toX),row:Math.round(p.toY)},false)}
    }
    const keep=tick%10===0||(g.phase as string)!=='playing',frame=observeReplayState(tracker,g,keep)
    if(keep)storeReplayFrame(frames,frame,true)
  }
  const ended=g.phase!=='playing',winner=ended?g.winner??'draw':null
  const own=armyStrength(g,learner).total,theirs=armyStrength(g,opp).total
  const score=ended?(winner===learner?1:winner===opp?0:.5):own+theirs>0?own/(own+theirs):.5
  // The review is written for the opponent's seat: its 'enemy' findings are the learner's.
  const record={id:`school:${task.kind}:${task.seed}:${task.index}`,roomCode:'SCHOOL',side:opp,opponentName:'ИИ',mapId:task.mapId,outcome:winner===opp?'victory':winner===learner?'defeat':'draw',reason:g.endReason??'abandoned',ownLosses:g.stats.casualties[opp],enemyLosses:g.stats.casualties[learner],durationSeconds:g.time,finishedAt:0,replayAvailable:true,mode:'training'} as BattleRecord
  const recording={revision:2,authoritative:true,mapId:task.mapId,tickMs:50,durationSeconds:g.time,blueNickname:'B',redNickname:'R',frames,events:tracker.events,
    ...(g.match.terrainRules?{terrainRules:g.match.terrainRules}:{}),...(tracker.fieldEvidence?{fieldEvidence:tracker.fieldEvidence}:{}),
    aiIntent:Object.fromEntries((['blue','red'] as const).filter(s=>bots[s].doctrine).map(s=>[s,bots[s].doctrine!.intent]))} as ReplayRecording
  const review=fullDoctrineReview(recording,record)
  const ownFindings=(review?.findings??[]).filter(f=>f.side==='own')
  return {score:Math.round(score*1000)/1000,seconds:Math.round(g.time*10)/10,endReason:g.endReason??null,
    learnerMarks:normalizeSchoolMarks(worstMarks(aiFindings(review))),opponentMarks:normalizeSchoolMarks(worstMarks(ownFindings))}
}
