/** One worker of scripts/doctrine-bench.mjs: plays the AI-vs-AI battles of the
 * task list given in argv[2] (JSON file) headlessly and prints a JSON array.
 * Deterministic: the result depends only on map, seed and both controllers. */
import {readFileSync} from 'node:fs'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {createMatchConfig} from '../src/core/match'
import {createBotCtx,updateBot,ENDGAME_RULES} from '../src/core/mechanics/mechanic1/bot'
import {FINALE_RULES} from '../src/core/mechanics/mechanic1/finale'
import {TEMPO_RULES} from '../src/core/mechanics/mechanic1/tempo'
import {DOCTRINE_ABLATION,DOCTRINE_RULES,type DoctrineId} from '../src/core/mechanics/mechanic1/doctrine'
// Bench-only ablation of doctrine principles (scripts/doctrine-bench.mjs --ablate).
for(const flag of (process.env.DOCTRINE_ABLATE??'').split(',').filter(Boolean))DOCTRINE_ABLATION.add(flag)
import type {FieldRulesMode} from '../src/core/types'
import type {GameState} from '../src/core/mechanics/mechanic1/game-types'
import type {MapId} from '../src/core/maps/types'
import type {Side} from '../src/core/types'
import type {TrainingDifficulty} from '../src/core/training'
import {packOrderJournal,sideTempo,unpackOrderJournal,type OrderJournalEntry} from '../src/game/orderJournal'
import {applyLessons} from '../src/core/mechanics/mechanic1/lessons'
import {deployTroops,canSideObserveCell} from '../src/core/mechanics/mechanic1/update'
import {createReplayTracker,observeReplayState,recordReplayCommand} from '../src/game/replayRecorder'
import {storeReplayFrame} from '../src/game/replayFrame'
import {aiFindings,fullDoctrineReview,learnFromReview} from '../src/game/doctrine/lessons'
import {worstMarks,type LessonMemory,type LessonSnapshot} from '../shared/ai-lessons.mjs'
import type {BattleRecord,ReplayFrame,ReplayRecording} from '../src/types'

export interface BenchController {difficulty:TrainingDifficulty;tempoRules?:boolean;doctrineRules?:boolean;doctrine?:DoctrineId;endgameRules?:boolean}
export interface BenchTask {id:string;map:MapId;seed:number;blue:BenchController;red:BenchController;maxSeconds:number;fieldRules?:FieldRulesMode}
export interface SideMetrics {
  orders:number;perMinute:number;peak10s:number;medianGapSeconds:number|null
  deploys:number;merges:number;reversed:number;tracked:number;destroyedEnRoute:number
}
export interface BenchResult {id:string;map:string;seed:number;winner:Side|'draw'|null;endReason:string|null;seconds:number;journalBytes:number;sides:Record<Side,SideMetrics>
  /** Doctrine intent per seat (doctrineRules controllers only). */
  intent?:Partial<Record<Side,{doctrine:string;phases:Array<{t:number;phase:string}>;reserve:number}>>}

const DT=.05
const key=(x:number,y:number)=>`${Math.round(x)},${Math.round(y)}`
function occupied(g:GameState,side:Side):Set<string> {
  const cells=new Set<string>()
  for(const b of side==='red'?g.redBases:g.blueBases)cells.add(key(b.x,b.y))
  for(const p of g.outposts)if(p.side===side&&p.troops>0)cells.add(key(p.x,p.y))
  for(const c of g.columns)if(c.side===side&&!c.arrived)cells.add(key(c.tx,c.ty))
  return cells
}
const holds=(g:GameState,side:Side,x:number,y:number)=>(side==='red'?g.redBases:g.blueBases).some(b=>b.x===Math.round(x)&&b.y===Math.round(y))
  ||g.outposts.some(p=>p.side===side&&p.troops>0&&p.x===Math.round(x)&&p.y===Math.round(y))

export function playBenchBattle(task:BenchTask):BenchResult {
  const g=initGameState('blue',{match:{...createMatchConfig(task.map,'blue',task.seed),battleLimits:1,...(task.fieldRules?{fieldRules:task.fieldRules}:{})}})
  const create=(c:BenchController)=>createBotCtx(c.difficulty,{defenseRules:2,finaleRules:FINALE_RULES,...(c.tempoRules?{tempoRules:TEMPO_RULES}:{}),...(c.doctrineRules?{doctrineRules:DOCTRINE_RULES,...(c.doctrine?{doctrineId:c.doctrine}:{})}:{}),...(c.endgameRules?{endgameRules:ENDGAME_RULES}:{})})
  const bots={blue:create(task.blue),red:create(task.red)}
  const journal:OrderJournalEntry[]=[]
  const deployMeta:Array<{side:Side;from:string;to:string;at:number;merge:boolean}>=[]
  const tracked=new Map<string,{side:Side;x:number;y:number;troops:number}>()
  const empty={blue:{merges:0,reversed:0,tracked:0,destroyed:0},red:{merges:0,reversed:0,tracked:0,destroyed:0}}
  const limit=Math.round(task.maxSeconds/DT)
  for(let tick=0;tick<limit&&g.phase==='playing';tick++){
    updateGameState(g,DT)
    // A tracked column that vanished without leaving an own post at its last
    // position was destroyed on the way.
    const alive=new Set(g.columns.map(c=>c.id))
    for(const [id,c] of tracked){
      const col=g.columns.find(p=>p.id===id)
      if(col&&!col.arrived){c.x=col.x;c.y=col.y;c.troops=col.troops;continue}
      if(!alive.has(id)||col?.arrived){
        if(!holds(g,c.side,c.x,c.y))empty[c.side].destroyed++
        tracked.delete(id)
      }
    }
    for(const side of ['blue','red'] as const){
      if(g.phase!=='playing')break
      const before=occupied(g,side),known=new Set(g.columns.map(c=>c.id))
      const actions=updateBot(g,bots[side],{side})
      for(const a of actions){
        const p=a.payload as Record<string,number>
        const from=Number.isFinite(p.fromX)?{col:Math.round(p.fromX),row:Math.round(p.fromY)}:undefined
        journal.push({tick:g.tick,seconds:g.time,side,action:a.type==='deploy'||a.type==='artillery'||a.type==='art_move'?a.type:'unknown',
          ...(from?{from}:{}),to:{col:Math.round(p.toX),row:Math.round(p.toY)},...(Number.isFinite(p.percentage)?{percentage:p.percentage}:{}),accepted:true})
        if(a.type!=='deploy')continue
        const merge=before.has(key(p.toX,p.toY))
        if(merge)empty[side].merges++
        const fromKey=key(p.fromX,p.fromY),toKey=key(p.toX,p.toY)
        // Reversed: sent back to where it came from within 10 s.
        if(deployMeta.some(d=>d.side===side&&d.to===fromKey&&d.from===toKey&&g.time-d.at<=10))empty[side].reversed++
        deployMeta.push({side,from:fromKey,to:toKey,at:g.time,merge})
      }
      for(const c of g.columns)if(c.side===side&&!known.has(c.id)&&!c.arrived){tracked.set(c.id,{side,x:c.x,y:c.y,troops:c.troops});empty[side].tracked++}
    }
  }
  // The packed journal is what a report stores; check it round-trips.
  const packed=packOrderJournal(journal,{complete:true}),entries=unpackOrderJournal(packed)
  if(!entries||entries.length!==journal.length)throw new Error('journal round-trip failed')
  const sides={} as Record<Side,SideMetrics>
  for(const side of ['blue','red'] as const){
    const t=sideTempo(entries,side,g.time)
    sides[side]={orders:t.orders,perMinute:t.perMinute,peak10s:t.peak10s,medianGapSeconds:t.medianGapSeconds,
      deploys:entries.filter(e=>e.side===side&&e.action==='deploy').length,merges:empty[side].merges,reversed:empty[side].reversed,tracked:empty[side].tracked,destroyedEnRoute:empty[side].destroyed}
  }
  const intent:BenchResult['intent']={}
  for(const side of ['blue','red'] as const){const d=bots[side].doctrine;if(d)intent[side]={doctrine:d.id,phases:d.intent.phases.map(p=>({t:p.t,phase:p.phase})),reserve:d.intent.reserve?.length??0}}
  return {id:task.id,map:task.map,seed:task.seed,winner:g.phase==='playing'?null:g.winner??'draw',endReason:g.endReason??null,seconds:Math.round(g.time*10)/10,journalBytes:JSON.stringify(packed).length,sides,...(Object.keys(intent).length?{intent}:{})}
}

// ---- Learning series (lessonRules:1) ------------------------------------------------
/** A scripted «player-like» opponent: the exam controller plus a flank raid on
 * the learner's gun every 45 s along the flank the learner holds weaker (as far
 * as the raider can see) — it exploits missing screens and an unguarded gun. */
export type BenchScript='flank-raid'
export interface SeriesTask {id:string;series:true;map:MapId;seedBase:number;battles:number;learnerSide:Side;learner:BenchController;opponent:BenchController&{script?:BenchScript};learn:boolean;maxSeconds:number;fieldRules?:FieldRulesMode
  /** Lesson rules of the learner's controller (default: the current rules, 2). */
  lessonRules?:1|2}
export interface SeriesBattle {i:number;seed:number;score:number;seconds:number;endReason:string|null;marks:Record<string,string>;before:LessonSnapshot
  /** lessonRules:2 — lessons broken in an emergency (aiIntent.exceptions). */
  exceptions:number;exceptionRules:string[]}
export interface SeriesResult {id:string;series:true;rows:SeriesBattle[];final:LessonSnapshot}
const other=(s:Side):Side=>s==='blue'?'red':'blue'
function flankRaid(g:GameState,side:Side,memory:{nextAt:number}):void {
  if(g.time<memory.nextAt)return
  memory.nextAt+=45
  const target=other(side),bases=(side==='red'?g.redBases:g.blueBases).filter(b=>b.troops>=20).sort((a,b)=>b.troops-a.troops)
  if(!bases.length)return
  const seen=(x:number,y:number)=>canSideObserveCell(g,side,x,y)
  const strength=(cols:number[])=>g.outposts.filter(p=>p.side===target&&p.troops>0&&cols.includes(Math.round(p.x))&&seen(p.x,p.y)).reduce((n,p)=>n+p.troops,0)
  const col=strength([0,1,2])<=strength([7,8,9])?0:9
  const gun=target==='red'?g.redArt:g.blueArt
  const rear=target==='red'?1:18
  const to=gun.hp>0&&seen(gun.x,gun.y)?{x:Math.round(gun.x),y:Math.round(gun.y)}:{x:col,y:rear}
  deployTroops(g,bases[0].x,bases[0].y,to.x,to.y,side,50)
}
/** One recorded battle of a series; the review is the opponent's («player's») report. */
export function playRecordedBattle(task:SeriesTask,seed:number,lessons:LessonSnapshot,index:number):{score:number;seconds:number;endReason:string|null;review:ReturnType<typeof fullDoctrineReview>;exceptions:Array<{rule:string}>} {
  const g=initGameState('blue',{match:{...createMatchConfig(task.map,'blue',seed),battleLimits:1,...(task.fieldRules?{fieldRules:task.fieldRules}:{})}})
  const create=(c:BenchController)=>createBotCtx(c.difficulty,{defenseRules:2,finaleRules:FINALE_RULES,...(c.tempoRules?{tempoRules:TEMPO_RULES}:{}),...(c.doctrineRules?{doctrineRules:DOCTRINE_RULES,...(c.doctrine?{doctrineId:c.doctrine}:{})}:{})})
  const learner=task.learnerSide,opp=other(learner)
  const bots={[learner]:applyLessons(create(task.learner),lessons,{rules:task.lessonRules??2}),[opp]:create(task.opponent)} as Record<Side,ReturnType<typeof createBotCtx>>
  const tracker=createReplayTracker(),frames:ReplayFrame[]=[],script={nextAt:20}
  storeReplayFrame(frames,observeReplayState(tracker,g),true)
  const limit=Math.round(task.maxSeconds/DT)
  for(let tick=0;tick<limit&&g.phase==='playing';tick++){
    updateGameState(g,DT)
    for(const side of ['blue','red'] as const){
      if(g.phase!=='playing')break
      for(const a of updateBot(g,bots[side],{side})){const p=a.payload as Record<string,number>;recordReplayCommand(tracker,g,side,a,{col:Math.round(p.fromX??p.toX),row:Math.round(p.fromY??p.toY)},{col:Math.round(p.toX),row:Math.round(p.toY)},false)}
    }
    if(task.opponent.script==='flank-raid'&&g.phase==='playing')flankRaid(g,opp,script)
    // Events are observed every tick; visibility only on the frames that are kept.
    const keep=tick%10===0||(g.phase as string)!=='playing',frame=observeReplayState(tracker,g,keep)
    if(keep)storeReplayFrame(frames,frame,true)
  }
  const winner=g.phase==='playing'?null:g.winner??'draw'
  const score=winner===learner?1:winner===opp?0:.5
  const outcome=winner===opp?'victory':winner===learner?'defeat':'draw'
  const record:BattleRecord={id:`${task.id}:${index}`,roomCode:'BENCH',side:opp,opponentName:'ИИ',mapId:task.map,outcome,reason:g.endReason??'abandoned',ownLosses:g.stats.casualties[opp],enemyLosses:g.stats.casualties[learner],durationSeconds:g.time,finishedAt:index,replayAvailable:true,mode:'training',...(task.fieldRules?{fieldRules:task.fieldRules}:{})} as BattleRecord
  const recording:ReplayRecording={revision:2,authoritative:true,mapId:task.map,tickMs:50,durationSeconds:g.time,blueNickname:'B',redNickname:'R',frames,events:tracker.events,
    ...(task.fieldRules?{fieldRules:task.fieldRules}:{}),...(g.match.terrainRules?{terrainRules:g.match.terrainRules}:{}),...(tracker.fieldEvidence?{fieldEvidence:tracker.fieldEvidence}:{}),
    ...(bots[learner].doctrine?{aiIntent:{[learner]:bots[learner].doctrine!.intent}}:{})} as ReplayRecording
  return {score,seconds:Math.round(g.time*10)/10,endReason:g.endReason??null,review:fullDoctrineReview(recording,record),exceptions:bots[learner].doctrine?.intent.exceptions??[]}
}
/** A series of battles of one AI commander: with `learn` it takes its lessons
 * into the next battle, without it every battle starts with no lessons. */
export function playLearningSeries(task:SeriesTask):SeriesResult {
  let memory:LessonMemory|undefined
  const rows:SeriesBattle[]=[]
  for(let i=0;i<task.battles;i++){
    const seed=task.seedBase+i*7919,before:LessonSnapshot=task.learn?{...(memory?.strengths??{})}:{}
    const r=playRecordedBattle(task,seed,before,i)
    const marks=worstMarks(aiFindings(r.review)) as Record<string,string>
    if(task.learn&&r.review)memory=learnFromReview(memory,{id:`${task.id}:${i}`,at:i,review:r.review,before}).memory
    rows.push({i,seed,score:r.score,seconds:r.seconds,endReason:r.endReason,marks,before,exceptions:r.exceptions.length,exceptionRules:[...new Set(r.exceptions.map(e=>e.rule))]})
  }
  return {id:task.id,series:true,rows,final:memory?.strengths??{}}
}

if(process.argv[2]?.endsWith('.json')){
  const tasks=JSON.parse(readFileSync(process.argv[2],'utf8')) as Array<BenchTask|SeriesTask>
  const out:Array<BenchResult|SeriesResult>=[]
  for(const task of tasks)out.push('series' in task?playLearningSeries(task):playBenchBattle(task))
  process.stdout.write(JSON.stringify(out))
}
