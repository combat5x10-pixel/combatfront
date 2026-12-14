import {BRIGADE_TACTICAL_RULES} from '../brigade/policy'
import {enableTrainingLimits} from '../../core/mechanics/mechanic1/battle-limits'
import {TASK_OBJECTIVES,verificationResult,nextVerificationWork,finalizeVerification,acceptanceOf,type FullBattleEvidence,type VerificationPair} from './verification-evidence'
export {TASK_OBJECTIVES,VERIFICATION_CRITERION,verificationResult,finalizeVerification,type FullBattleEvidence,type VerificationPair} from './verification-evidence'
import {createCommandExercise,observeCommandTransfers,commandExerciseControl,verifyCommandActions,type CommandExercise} from './command-exercise'
import {createSkillEvidence,observeSkill,observeSkillTransfers,observeReconnaissance,skillAchievement,type SkillEvidence} from './skill-evidence'
import {legacyLesson,curriculumSkill} from './curriculum'
import {createVisualTrace,captureVisualFrame,captureVisualOrders,finishVisualTrace,type AcademyVisualTrace} from './visual-trace'
import {createMatchConfig} from '../../core/match'
import {initGameState} from '../../core/mechanics/mechanic1/init'
import {updateGameState,fireArtillery,canSideObserveCell} from '../../core/mechanics/mechanic1/update'
import {createBotCtx,updateBot} from '../../core/mechanics/mechanic1/bot'
import {armyStrength} from '../../core/mechanics/mechanic1/army-strength'
import {enemyDefaults,ENEMY_FIELDS,type EnemyNumericField,type EnemyTuning} from '../../core/enemy-ai'
import type {TrainingDifficulty} from '../../core/training'
import type {MapId} from '../../core/maps/types'
import type {GameState,Outpost} from '../../core/mechanics/mechanic1/game-types'
import {getMapCell} from '../../core/maps/terrain'
import {findPath} from '../../core/maps/pathfinding'
import {emptyBriefing} from '../brigade/briefing'
import {tickBattalion} from '../brigade/battalion-ai'
import type {BrigadeState} from '../brigade/model'
import type {BotCtx} from '../../core/mechanics/mechanic1/bot'
import {deterministicHash} from '../../core/deterministic'
import {startTournamentBout,advanceTournamentBout,type TournamentBoutCheckpoint} from './benchmarks'
import {conditionalCandidates} from './conditional-search'
import {TRAINING_MAPS,VALIDATION_MAPS,TERRAIN_TRAINING_MAPS} from './map-tiers'
import {LADDER_PAIRS,ladderFixtures,ladderFingerprint,boutScore,type FrozenLadder,type LadderOutcome,type LadderPair} from './elo'
import type {PoolOpponent} from './opponent-pool'
import {ACADEMY_RULES,ACADEMY_DIFFICULTY,tuningFingerprint,type CommanderId,type LessonKind,type TrialMetric,type Verification,type TrialTaskEvidence} from './domain'
/** A timed exercise measures one task. It never declares a championship winner. */
export const ACADEMY_TASK_HORIZON_SECONDS=60
/** Frozen alternatives, not parameter bonuses. Each still needs its own complete trials. */
export function lessonCandidates(kind:LessonKind,base:EnemyTuning,context:{personalKey?:string;commander?:CommanderId;locked?:readonly string[]}={}):Array<{label:string;patch:Partial<EnemyTuning>}>{
 // Three patch kinds: global scalars (historical order, first), then a
 // conditional value in an existing plan branch and a new conditional branch.
 // The conditional kinds need the commander identity of the plan they extend.
 const scalar=scalarCandidates(kind,base,context)
 return context.commander?[...scalar,...conditionalCandidates(kind,base,context.commander,context.personalKey??tuningFingerprint(base),context.locked)]:scalar
}
function scalarCandidates(kind:LessonKind,base:EnemyTuning,context:{personalKey?:string}):Array<{label:string;patch:Partial<EnemyTuning>}>{
 const lesson=curriculumSkill(kind)
 if(lesson){
  const proposals:Array<{label:string;patch:Partial<EnemyTuning>}>= [1,2,3].map(variant=>({label:`${lesson.title} · вариант ${variant}`,patch:{...(lesson.direction===8?{artilleryEarlyMove:1,rearDefense:100,caution:Math.min(100,70+variant*10)}:{}),academySkills:{...base.academySkills,[lesson.id]:variant}}}))
  if(['skill-01','skill-08','skill-18'].includes(kind)){
   // A scout size alone cannot adapt the rest of a personal battle plan.
   // Explore a bounded pair of tempo/protection alternatives on each axis;
   // neither direction is presumed better and every one needs the full proof.
   const axes:EnemyNumericField[]=['reservePercent','caution','aggression']
   const seed=deterministicHash(0x51ac,context.personalKey??tuningFingerprint(base))
   const seen=new Set(proposals.map(p=>tuningFingerprint({...base,...p.patch})))
   for(let i=0;i<6;i++){
    const axis=axes[(i+seed)%3],direction=(i+Math.floor(seed/3))%2?1:-1,range=ENEMY_FIELDS[axis],step=axis==='reservePercent'?5:10+(seed%3)*5
    const patch:Partial<EnemyTuning>={academySkills:{...base.academySkills,[lesson.id]:3},[axis]:Math.max(range.min,Math.min(range.max,base[axis]+direction*step))}
    const fingerprint=tuningFingerprint({...base,...patch});if(seen.has(fingerprint))continue;seen.add(fingerprint)
    proposals.push({label:`${lesson.title}: ${ENEMY_FIELDS[axis].label.toLowerCase()} ${direction>0?'выше':'ниже'}`,patch})
   }
  }
  return proposals
 }
 const maneuver=(id:import('./curriculum').CurriculumSkillId,variant=1):Partial<EnemyTuning>=>({academySkills:{...base.academySkills,[id]:variant}})
 const raw:Array<{label:string;patch:Partial<EnemyTuning>}>=kind==='rear'?[
  {label:'Ранний уход из-под огня',patch:{artilleryEarlyMove:1,rearDefense:Math.min(100,base.rearDefense+25),caution:Math.max(60,base.caution)}},
  {label:'Прикрытие орудия резервом',patch:{artilleryEarlyMove:1,rearDefense:100,caution:Math.max(70,base.caution),reservePercent:Math.min(50,base.reservePercent+15)}},
  {label:'Сохранение тыла при наступлении',patch:{artilleryEarlyMove:1,rearDefense:100,caution:90,aggression:Math.max(10,base.aggression-25),reservePercent:50}},
 ]:kind==='flank'?[
  {label:'Перехват обхода и фланговое прикрытие',patch:{flankDefense:Math.min(100,base.flankDefense+30),rearDefense:Math.min(100,base.rearDefense+15)}},
  {label:'Поддержка флангового заслона',patch:{flankDefense:Math.min(100,base.flankDefense+50),rearDefense:Math.min(100,base.rearDefense+25),coordination:Math.min(100,base.coordination+25)}},
  {label:'Подвижный резерв фланга',patch:{flankDefense:100,rearDefense:Math.min(100,base.rearDefense+25),reservePercent:Math.min(50,base.reservePercent+10),caution:Math.min(90,base.caution+15)}},
 ]:kind==='concentration'?[
  {label:'Сбор ударной группы перед продвижением',patch:maneuver('skill-13')},
  {label:'Сбор усиленной ударной группы',patch:maneuver('skill-13',2)},
  {label:'Сбор максимальной ударной группы',patch:maneuver('skill-13',3)},
 ]:[
  {label:'Малая разведгруппа перед продвижением',patch:maneuver('skill-01')},
  {label:'Разведка и сбор сил для обхода',patch:maneuver('skill-18')},
  {label:'Усиленная разведгруппа перед продвижением',patch:maneuver('skill-01',2)},
 ]
 // Bounded local exploration retains personal baselines and explores both
 // tempo and protection. A stable personal/lesson key orders the probes; every
 // proposal still needs the same independent proof, never a free trait bonus.
 const axes:Record<import('./curriculum').LegacyLessonKind,Array<EnemyNumericField>>={rear:['reservePercent','caution','aggression'],flank:['flankDefense','reservePercent','flank'],concentration:['concentration','aggression','reservePercent'],recon:['recon','flank','aggression']}
 const seed=deterministicHash(0x51ac,context.personalKey??tuningFingerprint(base))
 for(let i=0;i<6;i++){
  const axis=axes[legacyLesson(kind)][(i+seed)%3],direction=((i+Math.floor(seed/3))%2?1:-1),range=ENEMY_FIELDS[axis]
  const step=axis==='reservePercent'?5:10+(seed%3)*5
  const value=Math.max(range.min,Math.min(range.max,base[axis]+direction*step))
  const companion=kind==='rear'?'artilleryEarlyMove':kind==='flank'?'coordination':kind==='concentration'?'coordination':'tacticalDepth'
  raw.push({label:`Персональная проверка: ${ENEMY_FIELDS[axis].label.toLowerCase()} ${direction>0?'выше':'ниже'}`,patch:{[axis]:value,[companion]:Math.min(ENEMY_FIELDS[companion].max,base[companion]+(companion==='coordination'?5:1))}})
 }
 const seen=new Set<string>()
 return raw.map(c=>({...c,patch:Object.fromEntries(Object.entries(c.patch).filter(([k,v])=>JSON.stringify(base[k as keyof EnemyTuning])!==JSON.stringify(v)))})).filter(c=>{const key=JSON.stringify(c.patch);if(!Object.keys(c.patch).length||seen.has(key))return false;seen.add(key);return true})
}
export function lessonPatch(kind:LessonKind,base:EnemyTuning,variant=0):Partial<EnemyTuning>{return lessonCandidates(kind,base)[variant]?.patch??{}}
function fieldPosition(game:GameState,id:string,side:'blue'|'red',x:number,y:number,troops:number):Outpost{
 const cells=Array.from({length:200},(_,i)=>({x:i%10,y:Math.floor(i/10)})).filter(p=>getMapCell(game.match.mapId,p.x,p.y).layers.passable&&![...game.blueBases,...game.redBases,...game.outposts].some(b=>b.x===p.x&&b.y===p.y))
 cells.sort((a,b)=>Math.abs(a.x-x)+Math.abs(a.y-y)-Math.abs(b.x-x)-Math.abs(b.y-y)||a.x-b.x||a.y-b.y)
 return {id,side,...cells[0],troops,ready:true,level:2,range:2,size:2,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false}
}
/** Scenario groups are deployments from the initial hundred, not extra troops.
 * Both compared policies receive this same allocation before their first tick. */
function allocateExerciseForces(game:GameState):void{
 for(const side of ['blue','red'] as const){
  const posts=game.outposts.filter(p=>p.side===side),bases=side==='red'?game.redBases:game.blueBases
  const field=posts.reduce((n,p)=>n+p.troops,0)
  if(field>100){
   const shares=posts.map(p=>({p,exact:p.troops*100/field}));let left=100
   for(const share of shares){share.p.troops=Math.floor(share.exact);left-=share.p.troops}
   for(const share of shares.sort((a,b)=>(b.exact-Math.floor(b.exact))-(a.exact-Math.floor(a.exact))||a.p.id.localeCompare(b.p.id))){if(left--<=0)break;share.p.troops++}
  }
  const remaining=100-posts.reduce((n,p)=>n+p.troops,0)
  bases.forEach((p,i)=>p.troops=Math.floor(remaining/bases.length)+Number(i<remaining%bases.length))
 }
}
/** A reconnaissance exercise must actually begin outside friendly observation.
 * Select using the complete initial battlefield, independently of either tested
 * policy. Keep a real traversable route; never manufacture an 'unknown' flag. */
function reconnaissanceTarget(game:GameState,preferred:{x:number;y:number}):{x:number;y:number}{
 const own=[...game.redBases,...game.outposts.filter(p=>p.side==='red')].filter(p=>p.troops>=12)
 const occupied=[...game.redBases,...game.blueBases,...game.outposts]
 const targets=Array.from({length:90},(_,i)=>({x:i%10,y:8+Math.floor(i/10)}))
  .filter(p=>getMapCell(game.match.mapId,p.x,p.y).layers.passable&&!occupied.some(q=>q.x===p.x&&q.y===p.y)&&!own.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<=2)&&!canSideObserveCell(game,'red',p.x,p.y))
  .map(p=>({point:p,distance:Math.min(...own.map(source=>{const path=findPath(game.match.mapId,{col:source.x,row:source.y},{col:p.x,row:p.y});return path?path.length-1:Infinity}))}))
  .filter(p=>Number.isFinite(p.distance))
 targets.sort((a,b)=>a.distance-b.distance||Math.abs(a.point.x-preferred.x)+Math.abs(a.point.y-preferred.y)-Math.abs(b.point.x-preferred.x)-Math.abs(b.point.y-preferred.y)||a.point.y-b.point.y||a.point.x-b.point.x)
 if(!targets.length)throw new Error('Учебная карта не содержит достижимого ненаблюдаемого участка для разведки')
 return targets[0].point
}
/** Uses the real subordinate executor with an attack still in force, not a replica. */
function brigadeExercise(game:GameState,tuning:EnemyTuning,difficulty:TrainingDifficulty,policyRevision:0|1,defenseRules:0|1|2):BrigadeState{
 const briefing=emptyBriefing();briefing.group={...tuning,attackPercent:50}
 return {revision:1,config:{...(defenseRules?{defenseRules}:{}),...(policyRevision===1?{tacticalRules:BRIGADE_TACTICAL_RULES}:{}),count:3,seed:game.match.seed,difficulty,officers:'ai',terrainRules:2,briefings:{red:briefing}},time:0,tick:0,sequence:0,winner:null,lostSectors:[],nextCommander:12,
  reserve:{blue:[0,0,0],red:[0,0,0]},convoys:[],transfers:[],notices:[],
  sectors:[0,1,2].map(()=>({game,orders:{blue:{},red:{attack:{kind:'attack',from:{col:5,row:3},to:{col:5,row:13},percent:50,at:0}}},logistics:{},nextAction:{blue:0,red:0},doctrine:{red:{...tuning,attackPercent:50}}})),
 }
}
/** Everything needed to resume an exercise at a tick boundary. Sets/maps
 * have explicit JSON-safe representations; brigade sectors rebind the shared
 * game after decoding so both executors operate on the same battlefield. */
export interface AcademyScenarioCheckpoint {
 auxiliaryGames?:[GameState,GameState]
 command?:CommandExercise
 objectiveBattle?:boolean
 skill?:SkillEvidence
 visual?:AcademyVisualTrace
 metricVersion?:4|5;brigadePolicyRevision?:0|1;defenseRules?:0|1|2;
 /** Order budget of both battalion controllers (opt-in, see mechanic1/tempo.ts). */
 tempoRules?:1
 /** Commander intent of both battalion controllers (opt-in, see mechanic1/doctrine.ts). */
 doctrineRules?:1
 /** 2: disjoint academy map tiers (training / validation); absent on historical exercises. */
 mapTiers?:2
 revision:1;kind:LessonKind;mode:'battalion'|'brigade';seed:number;holdout:boolean;limitTicks:number;ticks:number
 game:GameState;bot:BotCtx;opponent:BotCtx;brigade?:BrigadeState
 initial:number;initialEnemy:number;startingGun:{x:number;y:number};observed:string[]
 actions:number;errors:number;gunMoves:number;incomingShells:number;successfulEvasions:number;breachSeconds:number;nextShellAt:number
 threats:Record<string,{x:number;y:number;hp:number}>
}
export function startAcademyScenario(tuning:EnemyTuning,seed:number,kind:LessonKind,holdout=false,controlTuning?:EnemyTuning,durationSeconds=ACADEMY_TASK_HORIZON_SECONDS,mode:'battalion'|'brigade'=seed%2?'brigade':'battalion',versions:{metricVersion?:4|5;brigadePolicyRevision?:0|1;defenseRules?:0|1|2;mapTiers?:2;tempoRules?:1;doctrineRules?:1}={}):AcademyScenarioCheckpoint{
 const difficulty=ACADEMY_DIFFICULTY,maps:readonly MapId[]=versions.mapTiers===2?(holdout?VALIDATION_MAPS:curriculumSkill(kind)?.direction===3?TERRAIN_TRAINING_MAPS:TRAINING_MAPS):curriculumSkill(kind)?.direction===3?(holdout?['valley-v1','floodplain-v1']:['mining-v1','ravines-v1']):holdout?['highlands-v1','valley-v1']:['flat-v1','mining-v1']
 const match=createMatchConfig(maps[Math.floor(seed/2)%maps.length],'blue',seed),game=initGameState('blue',{match});game.stats.gameStartTime=0
 const defenseRules=versions.defenseRules??2,create=(difficulty:TrainingDifficulty)=>createBotCtx(difficulty,defenseRules||versions.tempoRules||versions.doctrineRules?{...(defenseRules?{defenseRules}:{}),...(versions.tempoRules?{tempoRules:versions.tempoRules}:{}),...(versions.doctrineRules?{doctrineRules:versions.doctrineRules}:{})}:undefined)
 const bot=create(difficulty),opponent=create(difficulty);bot.tuning={...tuning};opponent.tuning={...(controlTuning??enemyDefaults(difficulty))}
 const lane=Math.floor(seed/4)%2?0:9,descriptor=curriculumSkill(kind),exercise=legacyLesson(kind)
 if(exercise==='flank'){game.outposts.push(fieldPosition(game,'academy-raid','blue',lane,5,25+seed%20));game.outposts.push(fieldPosition(game,'academy-lookout','red',lane,7,3));game.redBases[0].troops-=3}
 if(exercise==='concentration'||exercise==='recon'){
  game.outposts.push(fieldPosition(game,'academy-screen','blue',seed%3+3,9,35+seed%25))
  game.outposts.push(fieldPosition(game,'academy-group','red',lane,5,25));game.redBases[0].troops-=25
 }
 const target={x:lane===0?2:7,y:kind==='skill-42'?16:descriptor?.direction===6||descriptor?.direction===8||descriptor?.direction===10||descriptor?.direction===11?5:10}
 if(descriptor){
  game.outposts.push(fieldPosition(game,'academy-support','red',target.x,6,18+seed%7))
  game.redBases[0].troops=Math.max(5,game.redBases[0].troops-20)
  game.outposts.push(fieldPosition(game,'academy-obstacle','blue',target.x+(lane===0?2:-2),target.y+1,18+seed%12))
  if(kind==='skill-32'){game.outposts.push(fieldPosition(game,'academy-pin','blue',Math.min(9,game.redArt.x+1),game.redArt.y,6));game.outposts.push(fieldPosition(game,'academy-relief','red',Math.min(9,game.redArt.x+2),game.redArt.y+1,25))}
  if([8,9,10,11,14].includes(descriptor.direction))game.outposts.push(fieldPosition(game,'academy-threat','blue',lane===0?1:8,3,18+seed%8))
 }
 allocateExerciseForces(game)
 if(['skill-01','skill-08','skill-18'].includes(kind))Object.assign(target,reconnaissanceTarget(game,target))
 const cp:AcademyScenarioCheckpoint={...(versions.mapTiers===2?{mapTiers:2 as const}:{}),...(versions.tempoRules?{tempoRules:versions.tempoRules}:{}),...(versions.doctrineRules?{doctrineRules:versions.doctrineRules}:{}),defenseRules,metricVersion:versions.metricVersion??5,brigadePolicyRevision:versions.brigadePolicyRevision??BRIGADE_TACTICAL_RULES,revision:1,kind,mode,seed,holdout,limitTicks:Math.round(Math.max(20,Math.min(60,durationSeconds))*20),ticks:0,game,bot,opponent,
  ...(mode==='brigade'?{brigade:brigadeExercise(game,tuning,difficulty,versions.brigadePolicyRevision??BRIGADE_TACTICAL_RULES,defenseRules)}:{}),initial:armyStrength(game,'red').total,initialEnemy:armyStrength(game,'blue').total,
  startingGun:{x:game.redArt.x,y:game.redArt.y},observed:[],actions:0,errors:0,gunMoves:0,incomingShells:0,successfulEvasions:0,breachSeconds:0,nextShellAt:.5+(seed%8)*.35,threats:{}}
 if(descriptor){
  cp.skill=createSkillEvidence(game,target,kind)
  if(cp.brigade)for(const sector of cp.brigade.sectors)sector.orders.red.attack!.to={col:target.x,row:target.y}
  if(descriptor.direction===12){
   cp.command=createCommandExercise(game,Number(kind.slice(6)))
   if(cp.brigade){const orders=cp.brigade.sectors[1].orders.red
    if(kind==='skill-43')orders.attack!.percent=35
    if(kind==='skill-44'){delete orders.attack;orders.defend={kind:'defend',from:{col:0,row:8},to:{col:9,row:8},percent:100,at:0}}
    if(kind==='skill-46'){cp.auxiliaryGames=[structuredClone(game),structuredClone(game)];const p=game.redBases[0];cp.brigade.transfers=[{id:1,side:'red',sector:1,target:2,kind:'transfer',cohort:{[p.id]:p.troops},amount:p.troops,waiting:'arrival'}]}
   }
  }
  if(descriptor.direction===14){cp.objectiveBattle=true;cp.limitTicks=Number.MAX_SAFE_INTEGER}
 }
 enableTrainingLimits(game);game.battleBudget!.used={blue:0,red:0};
 cp.visual=createVisualTrace(game);if(mode==='brigade')cp.visual.intent={side:'red',from:[5,3],to:descriptor?[target.x,target.y]:[5,13]};compactExercise(cp);return cp
}
function compactExercise(cp:AcademyScenarioCheckpoint):void{
 // Sector decision state persists; only duplicate references to cp.game are omitted.
 if(cp.brigade)for(const sector of cp.brigade.sectors)delete (sector as Partial<typeof sector>).game
}
export function scenarioMetric(cp:AcademyScenarioCheckpoint):TrialMetric{
 // Display strength rounds bases and field troops separately and may include
 // regenerated troops. Compare actual combat casualties in every lesson.
 const {game,kind}=cp,remaining=armyStrength(game,'red').total,losses=game.stats.casualties.red,enemyLosses=game.stats.casualties.blue
 const forwardTroops=[...game.outposts,...game.columns.filter(c=>!c.arrived)].filter(p=>p.side==='red'&&p.y>=8).reduce((n,p)=>n+p.troops,0)
 const safe=game.redArt.hp>0&&game.redArt.neutralizedBy===null,gunFraction=Math.max(0,game.redArt.hp)/9,survival=Math.min(1,remaining/Math.max(1,cp.initial))
 const pendingShells=Object.keys(cp.threats).length,resolvedShells=Math.max(0,cp.incomingShells-pendingShells)
 const measuredShells=cp.metricVersion===5?resolvedShells:cp.incomingShells
 const taskScore=cp.skill?skillAchievement(kind,cp.skill,game).score:kind==='rear'?gunFraction*70+(measuredShells?cp.successfulEvasions/measuredShells:0)*30
  :kind==='flank'?Math.max(0,1-cp.breachSeconds/Math.max(1,game.time))*60+gunFraction*25+Math.min(1,enemyLosses/40)*15
  :kind==='concentration'?Math.min(1,forwardTroops/35)*45+Math.min(1,enemyLosses/40)*40+survival*15
  :Math.min(1,cp.observed.length/60)*55+Math.min(1,forwardTroops/25)*30+survival*15
 const skill=cp.skill?skillAchievement(kind,cp.skill,game):undefined
 const compactSkill=skill?{score:skill.score,opportunity:skill.opportunity,fulfilled:skill.fulfilled,facts:skill.facts}:undefined
 const task:TrialTaskEvidence={policyFingerprint:tuningFingerprint(cp.bot.tuning!),...(compactSkill?{skill:compactSkill}:{}),kind,mode:cp.mode,...(cp.mapTiers===2?{mapId:game.match.mapId}:{}),objective:TASK_OBJECTIVES[kind],seconds:game.time,...(cp.metricVersion===5?{metricVersion:5 as const,pendingShells,resolvedShells}:{}),gunMoves:cp.gunMoves,successfulEvasions:cp.successfulEvasions,incomingShells:cp.incomingShells,breachSeconds:cp.breachSeconds,enemyLosses,forwardTroops,observedCells:cp.observed.length,survivalFraction:survival}
 return {visual:cp.visual?finishVisualTrace(cp.visual,game):undefined,score:safe?Math.max(0,Math.min(100,taskScore)):0,losses,gunHp:game.redArt.hp,actions:cp.actions,errors:cp.errors,won:Number(game.winner==='red'),defeats:Number(game.winner==='blue'),gunLost:Number(!safe),scenarios:1,task,...(game.winner==='red'?{victorySeconds:game.time}:{})}
}
export function advanceAcademyScenario(input:AcademyScenarioCheckpoint,maxTicks=1200,budgetMs=1500,options:{human?:boolean;inPlace?:boolean}={}):{checkpoint:AcademyScenarioCheckpoint;result?:TrialMetric}{
 const cp=options.inPlace?input:structuredClone(input),{game,kind}=cp,deadline=Date.now()+Math.max(1,budgetMs),until=Math.min(cp.limitTicks,cp.ticks+Math.max(1,Math.floor(maxTicks))),first=cp.ticks
 if(cp.revision!==1||game.tick!==cp.ticks||cp.limitTicks<400||cp.limitTicks>1200&&!cp.objectiveBattle)throw new Error('Сохранённое упражнение повреждено')
 if(cp.brigade)cp.brigade.sectors.forEach((sector,index)=>{sector.game=index===1?game:cp.auxiliaryGames?.[index===0?0:1]??game})
 cp.visual??=createVisualTrace(game)
 const observed=new Set(cp.observed),stopTransfers=cp.command?observeCommandTransfers(game,cp.command,cp.brigade):()=>{},stopSkillTransfers=cp.skill?observeSkillTransfers(game,cp.skill):()=>{}
 while(cp.ticks<until&&game.phase==='playing'&&!cp.errors&&(cp.ticks===first||Date.now()<deadline)){
  if(!options.human&&legacyLesson(kind)==='rear'&&game.time>=cp.nextShellAt){
   const gun=game.redArt,target=canSideObserveCell(game,'blue',gun.x,gun.y)?{x:Math.round(gun.x),y:Math.round(gun.y)}:cp.startingGun
   if(fireArtillery(game,'blue',target.x,target.y)){captureVisualOrders(cp.visual,game,'blue',[{type:'artillery',payload:{fromX:game.blueArt.x,fromY:game.blueArt.y,toX:target.x,toY:target.y}}]);const shell=game.projectiles.at(-1)!;cp.threats[shell.id]={...target,hp:gun.hp};cp.incomingShells++;cp.nextShellAt=game.time+8}
  }
  updateGameState(game,.05,{baseRegeneration:curriculumSkill(kind)?.direction===11})
  if(cp.skill&&['skill-01','skill-08','skill-18'].includes(kind))observeReconnaissance(game,cp.skill)
  const commandControl=cp.command?commandExerciseControl(game,cp.command,cp.brigade):{}
  const orders=options.human?[]:cp.brigade?(cp.brigade.time=game.time,cp.brigade.tick=game.tick,tickBattalion(cp.brigade,1,'red',{record:false,trainingTuning:cp.bot.tuning})):updateBot(game,cp.bot,{...(cp.skill&&!cp.objectiveBattle?{objective:cp.skill.target}:{}),...commandControl})
  captureVisualOrders(cp.visual,game,'red',orders)
  if(cp.command){verifyCommandActions(game,cp.command,orders);if(cp.skill)cp.skill.command={issued:cp.command.issued,fulfilled:cp.command.violations===0&&(kind==='skill-43'?cp.command.sent>0:kind==='skill-45'?cp.command.changed:cp.actions>0),violations:cp.command.violations}}
  if(cp.skill)observeSkill(game,cp.skill,orders,kind,cp.ticks%10===0?.5:0)
  cp.actions+=orders.length;cp.gunMoves+=orders.filter(a=>a.type==='art_move').length
  if(options.human||legacyLesson(kind)!=='rear')captureVisualOrders(cp.visual,game,'blue',updateBot(game,cp.opponent,{side:'blue',...(kind==='flank'?{objective:{x:cp.startingGun.x,y:1}}:{})}))
  for(const [id,target] of Object.entries(cp.threats))if(!game.projectiles.some(s=>s.id===id&&!s.arrived)){
   if(game.redArt.hp>=target.hp&&(Math.abs(game.redArt.x-target.x)>.6||Math.abs(game.redArt.y-target.y)>.6))cp.successfulEvasions++
   delete cp.threats[id]
  }
  if(game.outposts.some(p=>p.side==='blue'&&p.troops>0&&p.y<=3)||game.columns.some(p=>p.side==='blue'&&!p.arrived&&p.troops>0&&p.y<=3))cp.breachSeconds+=.05
  if(legacyLesson(kind)==='recon'&&cp.ticks%10===0)for(let y=5;y<=12;y++)for(let x=0;x<10;x++)if(canSideObserveCell(game,'red',x,y))observed.add(`${x},${y}`)
  cp.ticks++;captureVisualFrame(cp.visual,game)
  if(!Number.isFinite(armyStrength(game,'red').total)||game.redArt.hp<0)cp.errors++
 }
 stopTransfers();stopSkillTransfers();cp.observed=[...observed];compactExercise(cp)
 return {checkpoint:cp,...(cp.ticks>=cp.limitTicks||game.phase==='ended'||cp.errors?{result:scenarioMetric(cp)}:{})}
}
/** Offline deterministic convenience. Hosted work uses persisted tick slices. */
export function runAcademyScenario(tuning:EnemyTuning,_difficulty:TrainingDifficulty,seed:number,kind:LessonKind,holdout=false,controlTuning?:EnemyTuning,durationSeconds=ACADEMY_TASK_HORIZON_SECONDS,mode:'battalion'|'brigade'=seed%2?'brigade':'battalion'):TrialMetric{
 let step=advanceAcademyScenario(startAcademyScenario(tuning,seed,kind,holdout,controlTuning,durationSeconds,mode),1200,Infinity)
 while(!step.result)step=advanceAcademyScenario(step.checkpoint,1200,Infinity)
 return step.result
}
interface VerificationActive {phase:'primary'|'ladder'|'regression'|'battle';kind:LessonKind;index:number;side:'before'|'after';scenario?:AcademyScenarioCheckpoint;battle?:TournamentBoutCheckpoint}
/** Reservation credits are consumed once when a simulation starts, never per
 * resume. A partial pair, its exact policy and engine memory are durable. */
export interface VerificationCheckpoint {
 executedTicks?:number;
 metricVersion?:4|5;brigadePolicyRevision?:0|1;defenseRules?:0|1|2;
 /** 5: Elo ladder decision, 10/10 training/validation split, map tiers and opponent pool. */
 suite?:5
 opponents?:PoolOpponent[];opponentPolicies?:Record<string,EnemyTuning>
 ladder?:FrozenLadder;ladderRows?:LadderPair[];pendingLadderBefore?:LadderOutcome
 /** Base-side ladder outcomes shared by candidates of one race (same base, seeds and ladder). */
 ladderBaseCache?:LadderOutcome[]
 revision:4;rulesVersion:string;horizonSeconds:60;control:EnemyTuning;planFingerprint:string;base:EnemyTuning;candidate:EnemyTuning;difficulty:TrainingDifficulty;kind:LessonKind
 seeds:number[];rows:VerificationPair[];priorKinds:LessonKind[];regressionRows:Partial<Record<LessonKind,VerificationPair[]>>;fullBattleRows:VerificationPair[]
 active?:VerificationActive;pendingBefore?:TrialMetric;pendingBeforeTerminal?:FullBattleEvidence;startedScenarios:number;completedScenarios:number;workCredits:number;durationMs:number;result?:Verification
}
const verificationFingerprint=(p:Omit<VerificationCheckpoint,'planFingerprint'>)=>JSON.stringify([p.revision,p.rulesVersion,p.horizonSeconds,p.difficulty,p.kind,p.seeds,p.priorKinds,tuningFingerprint(p.base),tuningFingerprint(p.candidate),tuningFingerprint(p.control),...(p.metricVersion!==undefined||p.brigadePolicyRevision!==undefined?[p.metricVersion??4,p.brigadePolicyRevision??0]:[]),...(p.defenseRules!==undefined?[p.defenseRules]:[]),...(p.suite===5?[p.suite,p.opponents?.map(o=>[o.kind,o.source,o.fingerprint])??[],p.ladder?ladderFingerprint(p.ladder):null]:[])])
/** Index of the first validation pair: suite 5 splits 10/10 (sign test n=10), older suites 12/8. */
export const validationStart=(cp:Pick<VerificationCheckpoint,'suite'>)=>cp.suite===5?10:12
export function startVerification(base:EnemyTuning,candidate:EnemyTuning,_difficulty:TrainingDifficulty,kind:LessonKind,seedBase:number,priorKinds:LessonKind[]=[],acceptance?:{ladder:FrozenLadder;opponents?:{opponents:PoolOpponent[];policies:Record<string,EnemyTuning>}}):VerificationCheckpoint{
 const checkpoint:Omit<VerificationCheckpoint,'planFingerprint'>={...(acceptance?{suite:5 as const,ladder:structuredClone(acceptance.ladder),ladderRows:[],...(acceptance.opponents?{opponents:structuredClone(acceptance.opponents.opponents),opponentPolicies:structuredClone(acceptance.opponents.policies)}:{})}:{}),defenseRules:2,metricVersion:5,brigadePolicyRevision:BRIGADE_TACTICAL_RULES,revision:4,rulesVersion:ACADEMY_RULES,horizonSeconds:60,control:enemyDefaults(ACADEMY_DIFFICULTY),base:{...base},candidate:{...candidate},difficulty:ACADEMY_DIFFICULTY,kind,seeds:Array.from({length:20},(_,i)=>(seedBase+i*97)>>>0),rows:[],priorKinds:[...new Set(priorKinds)].filter(k=>k!==kind).sort(),regressionRows:{},fullBattleRows:[],startedScenarios:0,completedScenarios:0,workCredits:0,durationMs:0}
 return {...checkpoint,planFingerprint:verificationFingerprint(checkpoint)}
}
/** Work slices stop at engine tick boundaries. No deadline or exercise horizon
 * is a full-match result; full controls retain their checkpoint until artillery
 * loss is confirmed by the normal engine. */
export function advanceVerification(input:VerificationCheckpoint,pairs=2,options:{budgetMs?:number;maxNewScenarios?:number;useWorkCredits?:boolean;primaryLimit?:number}={}):VerificationCheckpoint{
 const cp=structuredClone(input)
 if(cp.rulesVersion!==ACADEMY_RULES||cp.revision!==4||cp.horizonSeconds!==60||cp.difficulty!==ACADEMY_DIFFICULTY||cp.seeds.length!==20||cp.rows.length>20||cp.planFingerprint!==verificationFingerprint(cp))throw new Error('План учебного испытания изменился; результаты нельзя объединять')
 if(cp.result)return cp
 const started=Date.now(),deadline=started+Math.max(1,options.budgetMs??1500),maxNew=options.maxNewScenarios??Math.max(1,Math.min(2,pairs))*2
 let startedHere=0,battleTicks=0,engineTicks=0
 while(Date.now()<deadline){
  const settled=finalizeVerification(cp)
  if(settled.result){cp.result=settled.result;break}
  // The reservation may hold eight scenarios, but a hosted invocation must
  // also bound actual engine work across exercises, including resumed ones.
  if(engineTicks>=2400)break
  const work=nextVerificationWork(cp)
  if(!work){cp.result=verificationResult(cp.rows,cp.seeds,cp.durationMs,cp.kind,cp.regressionRows,cp.priorKinds,cp.fullBattleRows,false,cp.metricVersion??4,cp.defenseRules??0,acceptanceOf(cp));break}
  // Racing stages stop at a nested seed prefix; they never settle a verdict.
  if(!cp.active&&work.phase==='primary'&&options.primaryLimit!==undefined&&work.index>=options.primaryLimit)break
  const fixtures=cp.ladder?ladderFixtures(cp.seeds[0],LADDER_PAIRS):[]
  if(!cp.active&&work.phase==='ladder'&&!cp.pendingLadderBefore){
   // The base policy's ladder result is remembered: an identical base, fixture
   // and frozen ladder reuse it instead of replaying the same deterministic bout.
   const cached=cp.ladderBaseCache?.[work.index]
   if(cached&&JSON.stringify(cached.fixture)===JSON.stringify(fixtures[work.index])){cp.pendingLadderBefore=structuredClone(cached);continue}
  }
  if(!cp.active){
   if(startedHere>=maxNew||options.useWorkCredits&&cp.workCredits<1)break
   cp.active={...work,side:(work.phase==='ladder'?cp.pendingLadderBefore:cp.pendingBefore)?'after':'before'}
   const tuning=cp.active.side==='before'?cp.base:cp.candidate
   const seed=work.phase==='primary'?cp.seeds[work.index]:deterministicHash(cp.seeds[0],`${work.phase}:${work.kind}:${work.index}`)
   if(work.phase==='ladder'){
    const f=fixtures[work.index],opponent=cp.ladder!.opponents[f.opponent].policy
    cp.active.battle=startTournamentBout({index:f.index,pair:f.index,leg:0,seed:f.seed,mapId:f.mapId,blue:'friendly:0',red:'enemy:0'},{'friendly:0':f.side==='blue'?tuning:opponent,'enemy:0':f.side==='red'?tuning:opponent} as Parameters<typeof startTournamentBout>[1],ACADEMY_DIFFICULTY,cp.defenseRules??0)
   }else if(work.phase==='battle'){
    const testSide=work.index%2?'blue':'red',fixture={index:work.index,pair:work.index,leg:0 as const,seed,mapId:(work.index%2?'valley-v1':'flat-v1') as MapId,blue:'friendly:0' as const,red:'enemy:0' as const}
    cp.active.battle=startTournamentBout(fixture,{'friendly:0':testSide==='blue'?tuning:cp.control,'enemy:0':testSide==='red'?tuning:cp.control} as Parameters<typeof startTournamentBout>[1],ACADEMY_DIFFICULTY,cp.defenseRules??0)
   }else cp.active.scenario=startAcademyScenario(tuning,seed,work.kind,work.phase==='regression'||work.index>=validationStart(cp),work.phase==='primary'&&cp.opponents?cp.opponentPolicies![cp.opponents[work.index].fingerprint]:cp.control,60,work.index%2?'brigade':'battalion',{metricVersion:cp.metricVersion??4,brigadePolicyRevision:cp.brigadePolicyRevision??0,defenseRules:cp.defenseRules??0,...(cp.suite===5?{mapTiers:2 as const}:{})})
   startedHere++;cp.startedScenarios++;if(options.useWorkCredits)cp.workCredits--
  }
  const active=cp.active
  const revision=cp.defenseRules??0
  if(active.scenario&&((active.scenario.bot.defenseRules??0)!==revision||(active.scenario.opponent.defenseRules??0)!==revision||active.scenario.brigade&&(active.scenario.brigade.config.defenseRules??0)!==revision)
    ||active.battle&&Object.values(active.battle.bots).some(b=>(b.defenseRules??0)!==revision))throw new Error('Исполнитель обороны изменился внутри проверки')
  if(active.scenario&&((active.scenario.metricVersion??4)!==(cp.metricVersion??4)||(active.scenario.brigadePolicyRevision??0)!==(cp.brigadePolicyRevision??0)))throw new Error('Версия метрики или исполнителя сохранённого упражнения изменена')
  let metric:TrialMetric|undefined,terminal:FullBattleEvidence|undefined
  if(active.battle){
   // Hosted CPU time need not advance Date.now. An unfinished full control
   // must persist after one minute instead of spinning until Worker termination.
   if(battleTicks>=1200)break
   const ticks=active.battle.ticks,step=advanceTournamentBout(active.battle,1200-battleTicks,Math.max(1,deadline-Date.now()))
   active.battle=step.checkpoint;battleTicks+=active.battle.ticks-ticks;engineTicks+=active.battle.ticks-ticks
   if(step.result&&active.phase==='ladder'){
    const f=fixtures[active.index],outcome:LadderOutcome={fixture:f,winner:step.result.winner as LadderOutcome['winner'],endReason:step.result.endReason!,seconds:step.result.seconds,score:boutScore(step.result.winner,f.side)}
    cp.completedScenarios++
    if(active.side==='before')cp.pendingLadderBefore=outcome
    else{if(!cp.pendingLadderBefore)throw new Error('Утеряна исходная половина пары лестницы');(cp.ladderRows??=[]).push({before:cp.pendingLadderBefore,after:outcome});delete cp.pendingLadderBefore}
    delete cp.active;continue
   }
   if(step.result){const side=active.index%2?'blue':'red';metric={...step.result[side],visual:step.result.visual};terminal={seed:step.result.fixture.seed,mapId:step.result.fixture.mapId,side,winner:step.result.winner!,endReason:step.result.endReason!,seconds:step.result.seconds}}
  }
  else if(active.scenario){const ticks=active.scenario.ticks,step=advanceAcademyScenario(active.scenario,Math.min(1200,2400-engineTicks),Math.max(1,deadline-Date.now()));active.scenario=step.checkpoint;engineTicks+=active.scenario.ticks-ticks;metric=step.result}
  else throw new Error('В контрольном испытании отсутствует сохранённый ход')
  if(!metric)continue
  if(metric.task&&metric.task.policyFingerprint!==tuningFingerprint(active.side==='before'?cp.base:cp.candidate))throw new Error('Испытание использовало другой профиль поведения')
  cp.completedScenarios++
  if(active.side==='before'){cp.pendingBefore=metric;if(terminal)cp.pendingBeforeTerminal=terminal}
  else{
   if(!cp.pendingBefore)throw new Error('Утеряна исходная половина контрольной пары')
   const row:VerificationPair={holdout:active.phase!=='primary'||active.index>=validationStart(cp),before:cp.pendingBefore,after:metric,...(terminal&&cp.pendingBeforeTerminal?{terminal:{before:cp.pendingBeforeTerminal,after:terminal}}:{})}
   if(active.phase==='primary')cp.rows.push(row)
   else if(active.phase==='regression')(cp.regressionRows[active.kind]??=[]).push(row)
   else cp.fullBattleRows.push(row)
   delete cp.pendingBefore;delete cp.pendingBeforeTerminal
  }
  delete cp.active
 }
 cp.executedTicks=(cp.executedTicks??0)+engineTicks
 cp.durationMs+=Date.now()-started
 if(cp.result)cp.result.durationMs=cp.durationMs
 // Finalisation itself consumes no additional simulation reservation.
 return finalizeVerification(cp)
}
export function verifyLesson(base:EnemyTuning,candidate:EnemyTuning,difficulty:TrainingDifficulty,kind:LessonKind,seedBase=1000,_pairs=20,budgetMs=15000):Verification{
 let cp=startVerification(base,candidate,difficulty,kind,seedBase)
 const deadline=Date.now()+Math.max(1,budgetMs)
 while(!cp.result&&Date.now()<deadline)cp=advanceVerification(cp,2,{budgetMs:Math.min(1500,deadline-Date.now()),maxNewScenarios:4})
 // This offline convenience cannot return durable work. Hosted callers use
 // advanceVerification directly and retain every unfinished control match.
 return cp.result??{...verificationResult(cp.rows,cp.seeds,cp.durationMs,cp.kind,cp.regressionRows,cp.priorKinds,cp.fullBattleRows,false,cp.metricVersion??4,cp.defenseRules??0,acceptanceOf(cp)),accepted:false,reason:'Контрольная серия ещё не завершена; изменение поведения не подтверждено. Продолжение требует сохранённого плана испытания.'}
}
