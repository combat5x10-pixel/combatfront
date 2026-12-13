import {ACADEMY_RULES,type LessonKind,type TrialMetric,type Verification,type VerificationCheck} from './domain'
import {extendLessons,curriculumSkill} from './curriculum'
import type {VerificationCheckpoint} from './training'
import {statisticalCriterion} from './acceptance-statistics'
import {measureLadder,LADDER_PAIRS,ELO_MIN_GAIN,ELO_REQUIRED_SCORE_GAIN,type FrozenLadder,type LadderPair} from './elo'
import {VALIDATION_MAPS} from './map-tiers'
import type {PoolOpponent} from './opponent-pool'
/** Suite-5 inputs: the decision is ladder Elo through the statistical criterion. */
export interface AcceptanceInput {suite:5;validationStart:number;ladder?:FrozenLadder;ladderRows:LadderPair[];opponents?:PoolOpponent[]}
export const acceptanceOf=(cp:Pick<VerificationCheckpoint,'suite'|'ladder'|'ladderRows'|'opponents'>):AcceptanceInput|undefined=>cp.suite===5?{suite:5,validationStart:10,...(cp.ladder?{ladder:cp.ladder}:{}),ladderRows:cp.ladderRows??[],...(cp.opponents?{opponents:cp.opponents}:{})}:undefined

export const TASK_OBJECTIVES:Record<LessonKind,string>=extendLessons({
 rear:'Сохранить орудие и сменить обстреливаемую позицию до повторного попадания',
 flank:'Не пропустить наблюдаемый обход к тылу при выполнении основного приказа',
 concentration:'Продвинуть группу с поддержкой и нанести урон без лишних потерь',
 recon:'Разведать и пройти неизвестный участок с сохранением разведывательной группы',
},s=>s.action)
const blank=():TrialMetric=>({score:0,losses:0,gunHp:0,actions:0,errors:0,won:0,defeats:0,gunLost:0,scenarios:0})
const average=(rows:TrialMetric[]):TrialMetric=>{
 const r=blank(),keys=['score','losses','gunHp','actions','errors','won','defeats','gunLost','scenarios'] as const
 for(const row of rows)for(const k of keys)r[k]+=row[k]
 for(const k of ['score','losses','gunHp','actions'] as const)r[k]/=Math.max(1,rows.length)
 const facts=rows.flatMap(row=>row.task?[row.task]:[])
 if(facts.length===rows.length&&facts.length){
  r.task={...facts[0]}
  for(const key of ['seconds','gunMoves','successfulEvasions','incomingShells','breachSeconds','enemyLosses','forwardTroops','observedCells','survivalFraction','resolvedShells','pendingShells'] as const){
   const values=facts.map(task=>task[key]);if(values.every((value):value is number=>typeof value==='number'&&Number.isFinite(value)))r.task[key]=values.reduce((a,b)=>a+b,0)/values.length
  }
 }
 const wins=rows.filter(row=>row.won===1&&typeof row.victorySeconds==='number')
 if(wins.length)r.victorySeconds=wins.reduce((n,row)=>n+row.victorySeconds!,0)/wins.length
 return r
}
export interface FullBattleEvidence {seed:number;mapId:string;side:'blue'|'red';winner:'blue'|'red'|'draw';endReason:string;seconds:number}
export interface VerificationPair {holdout:boolean;before:TrialMetric;after:TrialMetric;terminal?:{before:FullBattleEvidence;after:FullBattleEvidence}}
const comparableLoss=(rows:VerificationPair[])=>{
 // Equal unfinished battle status is not equal task outcome. A failed attempt
 // that never advances must not veto a successful mission merely for spending
 // fewer troops. Compare losses on equal task outcomes; full battles always
 // retain the original result-based comparison, including all their losses.
 const same=rows.filter(r=>r.before.won===r.after.won&&r.before.defeats===r.after.defeats&&r.before.gunLost===r.after.gunLost
  &&(r.terminal||!r.before.task?.skill||!r.after.task?.skill||r.before.task.skill.fulfilled===r.after.task.skill.fulfilled))
 return {pairs:same.length,before:same.reduce((n,r)=>n+r.before.losses,0)/Math.max(1,same.length),after:same.reduce((n,r)=>n+r.after.losses,0)/Math.max(1,same.length)}
}
const victoryTime=(rows:VerificationPair[])=>{
 const same=rows.filter(r=>r.before.won===1&&r.after.won===1&&typeof r.before.victorySeconds==='number'&&typeof r.after.victorySeconds==='number')
 return {pairs:same.length,before:same.reduce((n,r)=>n+r.before.victorySeconds!,0)/Math.max(1,same.length),after:same.reduce((n,r)=>n+r.after.victorySeconds!,0)/Math.max(1,same.length)}
}
const check=(code:string,scope:string,actual:number,required:number,comparison:VerificationCheck['comparison'],before?:number):VerificationCheck=>({code,scope,actual,required,comparison,...(before!==undefined?{before}:{}),passed:comparison==='eq'?actual===required:comparison==='gte'?actual>=required:actual<=required})
const safetyChecks=(rows:VerificationPair[],scope:string,score=true):VerificationCheck[]=>{
 const before=average(rows.map(r=>r.before)),after=average(rows.map(r=>r.after)),loss=comparableLoss(rows),time=victoryTime(rows)
 return [check('evidence_present',scope,rows.length,1,'gte'),check('defeats',scope,after.defeats,before.defeats,'lte',before.defeats),check('gun_losses',scope,after.gunLost,before.gunLost,'lte',before.gunLost),check('wins',scope,after.won,before.won,'gte',before.won),check('comparable_losses',scope,loss.after,loss.before+.01,'lte',loss.before),check('execution_errors',scope,after.errors,0,'eq'),check('comparable_victory_seconds',scope,time.after,time.before+.05,'lte',time.before),...(score?[check('task_score',scope,after.score,before.score-.000001,'gte',before.score)]:[])]
}
const safeRows=(rows:VerificationPair[],score=true)=>safetyChecks(rows,'',score).every(c=>c.passed)
const factualImprovement=(r:VerificationPair,kind:LessonKind)=>{
 const a=r.after.task,b=r.before.task;if(!a||!b||a.kind!==kind||b.kind!==kind||a.mode!==b.mode)return false
 if(curriculumSkill(kind))return !!a.skill?.opportunity&&!!b.skill?.opportunity&&a.skill.score>b.skill.score+.001
 return kind==='rear'?r.after.gunHp>r.before.gunHp+.001||a.successfulEvasions>b.successfulEvasions
  :kind==='flank'?a.breachSeconds<b.breachSeconds-.001||a.enemyLosses>b.enemyLosses+.001||r.after.gunHp>r.before.gunHp+.001
  :kind==='concentration'?a.forwardTroops>b.forwardTroops+.001||a.enemyLosses>b.enemyLosses+.001||(a.survivalFraction??0)>(b.survivalFraction??0)+.001
  :a.observedCells>b.observedCells||a.forwardTroops>b.forwardTroops+.001||(a.survivalFraction??0)>(b.survivalFraction??0)+.001
}
export const VERIFICATION_CRITERION='Конкретный навык должен выполняться во всех 8 контрольных парах: по 4 в каждом режиме, с реальными условиями для проверки обеих версий. Исправляются все исходно невыполненные задачи; уже выполненные сохраняются. Для общих упражнений — улучшение не менее чем в 4 из 8 пар. Средний прирост: 10% оставшегося расстояния до 100, не более 2 баллов и не менее 0,01; уже освоенный конкретный навык подтверждается без заявления прироста. Без ухудшения обоих режимов, прежних навыков, побед, времени сопоставимых побед, сохранности орудия и сопоставимых потерь. Затем 2 пары полных боёв со сменой сторон.'
/** Pure evidence gate, used also for rejection before expensive full controls.
 * Passing the short diagnostics alone never installs a policy. */
export const VERIFICATION_CRITERION_V5='Решение о приёмке — прирост Эло против замороженной лестницы из пяти соперников: 10 парных полных боёв на одинаковых сидах на валидационных картах. Средняя парная разность не меньше двух стандартных ошибок и не меньше 0,05 очка за бой, положительна на каждой валидационной карте, знаковый тест значим (p ≤ 0,06), прирост Эло не меньше 10. Балл задачи, потери, орудие и выполнение навыка — диагностика: по ним строится отчёт и проверка на регресс. 20 учебных пар (10 обучение, 10 валидация; соперники: 10 контрольная политика, 6 архив, 4 другие комбаты), прежние навыки и 2 пары полных боёв со сменой сторон сохраняются.'
export function verificationResult(results:VerificationPair[],seeds:number[],durationMs:number,kind:LessonKind,regressionRows:Partial<Record<LessonKind,VerificationPair[]>>={},priorKinds:LessonKind[]=[],fullRows:VerificationPair[]=[],diagnosticsOnly=false,metricVersion:4|5=4,defenseRules:0|1|2=2,acceptance?:AcceptanceInput):Verification{
 const suite5=acceptance?.suite===5,controlCount=suite5?20-acceptance!.validationStart:8
 const group=(holdout:boolean)=>({before:average(results.filter(r=>r.holdout===holdout).map(r=>r.before)),after:average(results.filter(r=>r.holdout===holdout).map(r=>r.after))})
 const training=group(false),holdout=group(true),gain=(before:TrialMetric,after:TrialMetric)=>(after.score-before.score)/Math.max(1,before.score)*100,improvement=gain(holdout.before,holdout.after)
 const comparableLosses={training:comparableLoss(results.filter(r=>!r.holdout)),holdout:comparableLoss(results.filter(r=>r.holdout))}
 const modes=Object.fromEntries((['battalion','brigade'] as const).map(mode=>{const rows=results.filter(r=>r.holdout&&r.before.task?.mode===mode&&r.after.task?.mode===mode),before=average(rows.map(r=>r.before)),after=average(rows.map(r=>r.after));return [mode,{pairs:rows.length,before,after,improvement:gain(before,after),safe:rows.length>=4&&safeRows(rows)}]})) as NonNullable<Verification['modes']>
 const comparableVictoryTime=victoryTime(results)
 const noRegression=results.length===20&&results.every(r=>r.before.task?.kind===kind&&r.after.task?.kind===kind)&&safeRows(results.filter(r=>!r.holdout))&&safeRows(results.filter(r=>r.holdout))&&Object.values(modes).every(m=>m.safe)
 const improvedPairs=results.filter(r=>r.holdout&&r.after.score>r.before.score+.000001&&factualImprovement(r,kind)).length
 const requiredGain=Math.max(.01,Math.min(2,(100-holdout.before.score)*.1))
 const hasSkill=!!curriculumSkill(kind),controlRows=results.filter(r=>r.holdout)
 const fulfilled=!hasSkill||controlRows.length===controlCount&&controlRows.every(r=>r.before.task?.skill?.opportunity&&r.after.task?.skill?.opportunity&&r.after.task.skill.fulfilled)
 const alreadyCompetent=hasSkill&&fulfilled&&controlRows.every(r=>r.before.task?.skill?.fulfilled)&&noRegression
 // Binary tasks already performed by the baseline cannot improve above 100.
 // Keep all eight successful controls and all safety checks; count improvements
 // against the genuinely unfinished tasks instead of demanding impossible gains.
 const unfinished=(rows:VerificationPair[])=>rows.filter(r=>!r.before.task?.skill?.fulfilled).length
 const requiredImprovements=hasSkill?Math.min(4,unfinished(controlRows)):4
 // Suite 5: task score is an explanation and regression guard; the decision is
 // ladder Elo through the same statistical criterion (task 4 → task 5).
 const scoreStats=suite5?statisticalCriterion(controlRows.map(r=>r.after.score-r.before.score),Object.fromEntries(VALIDATION_MAPS.map(map=>[map,controlRows.filter(r=>r.before.task?.mapId===map).map(r=>r.after.score-r.before.score)])),requiredGain,'diagnostic:validation_score',VALIDATION_MAPS):undefined
 const ladderRows=acceptance?.ladderRows??[],ladderDone=ladderRows.length===LADDER_PAIRS,ladder=suite5&&acceptance!.ladder?measureLadder(ladderRows,acceptance!.ladder):undefined
 const eloStats=ladder?statisticalCriterion(ladder.differences,ladder.families,ELO_REQUIRED_SCORE_GAIN,'ladder',VALIDATION_MAPS):undefined
 const eloPassed=!!ladder&&ladderDone&&!!eloStats?.passed&&ladder.gain>=ELO_MIN_GAIN
 const scoreLearned=fulfilled&&noRegression&&(alreadyCompetent||holdout.after.score-holdout.before.score+1e-9>=requiredGain&&improvedPairs>=requiredImprovements&&(!hasSkill||(['battalion','brigade'] as const).every(mode=>{
  const rows=controlRows.filter(r=>r.after.task?.mode===mode)
  return rows.filter(r=>factualImprovement(r,kind)).length>=Math.min(2,unfinished(rows))
 })))
 // A diagnostic gate before the ladder only screens regressions; once the
 // ladder series is complete it also carries the Elo decision.
 // A patch with no observable effect in any of the 20 paired scenarios never
 // earns ladder bouts: it cannot be stronger, and the series would only measure noise.
 const inert=suite5&&results.length>0&&results.every(r=>JSON.stringify(metricCore(r.before))===JSON.stringify(metricCore(r.after)))
 const learned=suite5?!inert&&noRegression&&(eloPassed||diagnosticsOnly&&!ladderDone&&!!acceptance!.ladder):scoreLearned
 const regression=Object.fromEntries(priorKinds.map(prior=>{const rows=regressionRows[prior]??[];return [prior,{pairs:rows.length,before:average(rows.map(r=>r.before)),after:average(rows.map(r=>r.after)),safe:rows.length===4&&(['battalion','brigade'] as const).every(mode=>{const subset=rows.filter(r=>r.before.task?.kind===prior&&r.after.task?.kind===prior&&r.before.task.mode===mode&&r.after.task.mode===mode);return subset.length===2&&safeRows(subset)})}]})) as NonNullable<Verification['regression']>
 const confirmedBattle=(r:VerificationPair)=>{
  const t=r.terminal;if(!t||t.before.seed!==t.after.seed||t.before.mapId!==t.after.mapId||t.before.side!==t.after.side)return false
  return (['before','after'] as const).every(key=>{const e=t[key],m=r[key];return Number.isSafeInteger(e.seed)&&Number.isFinite(e.seconds)&&e.seconds>0&&['captured','destroyed','simultaneous','exhausted'].includes(e.endReason)&&m.won===Number(e.winner===e.side)&&m.defeats===Number(e.winner!=='draw'&&e.winner!==e.side)&&(m.won===1||m.gunLost===1||e.endReason==='exhausted'&&e.winner==='draw'&&m.gunLost===0&&m.gunHp>0)})
 }
 const fullBattles={pairs:fullRows.length,before:average(fullRows.map(r=>r.before)),after:average(fullRows.map(r=>r.after)),safe:fullRows.length===2&&fullRows.every(confirmedBattle)&&new Set(fullRows.map(r=>r.terminal?.before.side)).size===2&&safeRows(fullRows,false),comparableVictoryTime:victoryTime(fullRows),evidence:fullRows.flatMap(r=>r.terminal?[{seed:r.terminal.before.seed,mapId:r.terminal.before.mapId,side:r.terminal.before.side,before:{winner:r.terminal.before.winner,endReason:r.terminal.before.endReason,seconds:r.terminal.before.seconds},after:{winner:r.terminal.after.winner,endReason:r.terminal.after.endReason,seconds:r.terminal.after.seconds}}]:[])}
 const retained=Object.values(regression).every(r=>r!.safe),accepted=learned&&(diagnosticsOnly||retained&&fullBattles.safe)
 const reason=suite5?inert?'Вариант не принят: изменение не проявилось ни в одной из 20 пар; серия против лестницы не проводилась.':suiteFiveReason(accepted,diagnosticsOnly,noRegression,ladderDone,eloPassed,retained,ladder?.gain):accepted?(diagnosticsOnly?'Целевые упражнения пройдены; требуется проверка прежних навыков и полные контрольные бои.':'Подтверждено улучшение целевой задачи в обоих режимах, сохранение прежних навыков и отсутствие ухудшения результатов полных контрольных боёв.')
  :!noRegression?'Вариант не принят: целевой навык, победы, время сопоставимых побед или потери ухудшились в одном из режимов; либо доказательства неполны.'
  :!learned?(hasSkill?'Вариант не принят: выполнение всех восьми контрольных задач, реальные условия их проверки или исправление исходных ошибок не подтверждены. Нужен другой способ выполнения задачи.':'Вариант не принят: устойчивое улучшение измеримых действий в четырёх контрольных парах не подтверждено. Нужен другой способ выполнения задачи.')
  :!retained?'Вариант не принят: ухудшился ранее освоенный навык; прежнее поведение сохранено.'
  :'Вариант не принят: полные контрольные бои не подтвердили сохранение побед, их темпа и сопоставимых потерь, либо ещё не завершены.'
 const baselineFinding=metricVersion===5&&kind==='rear'&&controlRows.length===controlCount&&controlRows.every(r=>r.before.errors===0&&r.before.gunLost===0&&r.before.score>=100-.000001&&(r.before.task?.resolvedShells??0)>0)?'already_satisfied' as const:undefined
 const checks:VerificationCheck[]=[check('primary_pairs','primary',results.length,20,'eq'),check('target_identity','primary',results.filter(r=>r.before.task?.kind===kind&&r.after.task?.kind===kind).length,20,'eq'),...safetyChecks(results.filter(r=>!r.holdout),'training'),...safetyChecks(controlRows,'holdout')]
 for(const mode of ['battalion','brigade'] as const){const rows=controlRows.filter(r=>r.before.task?.mode===mode&&r.after.task?.mode===mode);checks.push(check('mode_pairs',mode,rows.length,4,'gte'),...safetyChecks(rows,mode))}
 if(hasSkill)checks.push(check('fulfilled_controls',suite5?'diagnostic:holdout':'holdout',controlRows.filter(r=>r.before.task?.skill?.opportunity&&r.after.task?.skill?.opportunity&&r.after.task.skill.fulfilled).length,controlCount,'eq'))
 if(!alreadyCompetent){
  checks.push(check('measurable_gain',suite5?'diagnostic:holdout':'holdout',holdout.after.score-holdout.before.score+1e-9,requiredGain,'gte'),check('improved_pairs',suite5?'diagnostic:holdout':'holdout',improvedPairs,requiredImprovements,'gte'))
  if(hasSkill)for(const mode of ['battalion','brigade'] as const){const rows=controlRows.filter(r=>r.after.task?.mode===mode);checks.push(check('improved_pairs',suite5?'diagnostic:'+mode:mode,rows.filter(r=>factualImprovement(r,kind)).length,Math.min(2,unfinished(rows)),'gte'))}
 }
 if(scoreStats)checks.push(...scoreStats.checks)
 if(ladder&&eloStats)checks.push(check('ladder_pairs','ladder',ladderRows.length,LADDER_PAIRS,'eq'),check('elo_gain','ladder',ladder.gain,ELO_MIN_GAIN,'gte'),...eloStats.checks)
 if(!diagnosticsOnly){
  for(const prior of priorKinds){const rows=regressionRows[prior]??[];checks.push(check('retained_pairs',`retention:${prior}`,rows.length,4,'eq'));for(const mode of ['battalion','brigade'] as const){const subset=rows.filter(r=>r.before.task?.kind===prior&&r.after.task?.kind===prior&&r.before.task.mode===mode&&r.after.task.mode===mode);checks.push(check('mode_pairs',`retention:${prior}:${mode}`,subset.length,2,'eq'),...safetyChecks(subset,`retention:${prior}:${mode}`))}}
  checks.push(check('full_battle_pairs','battle',fullRows.length,2,'eq'),check('terminal_evidence','battle',fullRows.filter(confirmedBattle).length,2,'eq'),check('exchanged_sides','battle',new Set(fullRows.map(r=>r.terminal?.before.side)).size,2,'eq'),...safetyChecks(fullRows,'battle',false))
 }
 const elo=ladder&&acceptance?.ladder?{before:ladder.before,after:ladder.after,gain:ladder.gain,pairs:ladder.pairs,ladder:{rulesVersion:acceptance.ladder.rulesVersion,calibrated:acceptance.ladder.calibrated,frozenAt:acceptance.ladder.frozenAt},meanSeconds:ladder.meanSeconds,timeouts:ladder.timeouts,degeneration:ladder.gain>0&&ladder.meanSeconds.after>ladder.meanSeconds.before&&ladder.timeouts.after>ladder.timeouts.before}:undefined
 const opponents=acceptance?.opponents?Object.fromEntries((['control','archive','roster'] as const).map(kind=>[kind,acceptance.opponents!.filter(o=>o.kind===kind).length])):undefined
 return {defenseRules,...(suite5?{scoreDelta:holdout.after.score-holdout.before.score,...(elo?{elo}:{}),...(opponents?{opponents}:{})}:{}),...(baselineFinding?{baselineFinding}:{}),checks,scope:diagnosticsOnly?'skill_diagnostic':'complete_policy',alreadyCompetent,rulesVersion:ACADEMY_RULES,suiteVersion:suite5?5:4,metricVersion,target:{kind,label:TASK_OBJECTIVES[kind],unit:'баллов выполнения задачи из 100'},criterion:suite5?VERIFICATION_CRITERION_V5:VERIFICATION_CRITERION,modes,regression,fullBattles,comparableLosses,comparableVictoryTime,pairs:seeds.length,training,holdout,improvement,accepted,reason:baselineFinding&&!accepted?'Исходный профиль уже выполняет измеренную задачу защиты артиллерии во всех восьми контрольных парах. Изменение поведения не принято; ожидающие снаряды показаны отдельно. '+reason:alreadyCompetent&&accepted?'Навык уже выполнялся исходным профилем и подтверждён в обоих режимах. Прирост не заявляется. '+reason:reason,durationMs,seeds}
}
export function nextVerificationWork(cp:VerificationCheckpoint):{phase:'primary'|'ladder'|'regression'|'battle';kind:LessonKind;index:number}|undefined{
 if(cp.rows.length<20)return {phase:'primary',kind:cp.kind,index:cp.rows.length}
 if(cp.suite===5&&cp.ladder&&(cp.ladderRows?.length??0)<LADDER_PAIRS)return {phase:'ladder',kind:cp.kind,index:cp.ladderRows?.length??0}
 for(const kind of cp.priorKinds)if((cp.regressionRows[kind]?.length??0)<4)return {phase:'regression',kind,index:cp.regressionRows[kind]?.length??0}
 if(cp.fullBattleRows.length<2)return {phase:'battle',kind:cp.kind,index:cp.fullBattleRows.length}
 return undefined
}
/** Settle evidence already collected, without reserving or running a scenario.
 * A daily simulation limit must never strand the final verdict until tomorrow.
 * Incomplete controls remain incomplete: this does not shorten the proof. */
export function finalizeVerification(cp:VerificationCheckpoint):VerificationCheckpoint{
 if(cp.result||cp.rows.length!==20)return cp
 const diagnostic=verificationResult(cp.rows,cp.seeds,cp.durationMs,cp.kind,{},[],[],true,cp.metricVersion??4,cp.defenseRules??0,acceptanceOf(cp))
 if(!diagnostic.accepted)return {...cp,result:diagnostic}
 const checkedKinds=cp.priorKinds.filter(kind=>(cp.regressionRows[kind]?.length??0)===4)
 if(checkedKinds.length){
  const retention=verificationResult(cp.rows,cp.seeds,cp.durationMs,cp.kind,cp.regressionRows,checkedKinds,cp.fullBattleRows,false,cp.metricVersion??4,cp.defenseRules??0,acceptanceOf(cp))
  if(Object.values(retention.regression??{}).some(proof=>!proof?.safe))return {...cp,result:retention}
 }
 return nextVerificationWork(cp)?cp:{...cp,result:verificationResult(cp.rows,cp.seeds,cp.durationMs,cp.kind,cp.regressionRows,cp.priorKinds,cp.fullBattleRows,false,cp.metricVersion??4,cp.defenseRules??0,acceptanceOf(cp))}
}
/** Pure readiness check shared by the scheduler and foreground work gate.
 * It uses the same verdict logic as the worker and never starts a simulation. */
export function hasVerificationVerdict(cp:VerificationCheckpoint|undefined):boolean{
 if(!cp)return false
 if(cp.result)return true
 if(cp.rulesVersion!==ACADEMY_RULES||cp.revision!==4||cp.rows.length!==20)return false
 try{return !!finalizeVerification(cp).result}catch{return false}
}
/** Read-only progress is derived from saved evidence, never from a model reply.
 * A long full battle remains resumable, not a defeat or a timed draw. */
export function verificationProgress(cp:VerificationCheckpoint|undefined){
 if(!cp)return {status:'queued' as const,phase:null,reason:'not_started',primaryPairs:0,primaryRequired:20,retentionPairs:0,retentionRequired:0,fullBattlePairs:0,fullBattleRequired:2,checks:[] as VerificationCheck[]}
 const stale=cp.rulesVersion!==ACADEMY_RULES||cp.revision!==4
 const settled=stale?cp:finalizeVerification(cp),result=settled.result,work=nextVerificationWork(cp)
 return {status:stale?'blocked' as const:result?result.accepted?'accepted' as const:'rejected' as const:'testing' as const,
  phase:cp.active?.phase??work?.phase??null,
  reason:stale?'rules_changed':result?result.accepted?'verified':'criteria_not_met':cp.active?'resume_saved_scenario':cp.workCredits<1?'awaiting_compute_credit':'ready_for_next_scenario',
  primaryPairs:cp.rows.length,primaryRequired:20,...(cp.suite===5?{ladderPairs:cp.ladderRows?.length??0,ladderRequired:LADDER_PAIRS}:{}),retentionPairs:cp.priorKinds.reduce((n,k)=>n+(cp.regressionRows[k]?.length??0),0),retentionRequired:cp.priorKinds.length*4,fullBattlePairs:cp.fullBattleRows.length,fullBattleRequired:2,
  active:cp.active?{side:cp.active.side,kind:cp.active.kind,index:cp.active.index,ticks:cp.active.battle?.ticks??cp.active.scenario?.ticks??0}:null,
  startedScenarios:cp.startedScenarios,completedScenarios:cp.completedScenarios,checks:result?.checks??[],message:result?.reason??null}
}
const metricCore=(m:TrialMetric)=>[m.score,m.losses,m.gunHp,m.actions,m.errors,m.won,m.defeats,m.gunLost,m.victorySeconds??null]
function suiteFiveReason(accepted:boolean,diagnosticsOnly:boolean,noRegression:boolean,ladderDone:boolean,eloPassed:boolean,retained:boolean,gain?:number):string{
 const elo=gain===undefined?'':` Прирост Эло против лестницы: ${gain>=0?'+':''}${gain.toFixed(1)}.`
 if(accepted)return diagnosticsOnly?(ladderDone?'Прирост Эло подтверждён статистическим критерием; требуется проверка прежних навыков и полные контрольные бои.'+elo:'Регресса в учебных парах нет; требуется серия против замороженной лестницы.'):'Подтверждён прирост Эло против замороженной лестницы, без регресса задачи, прежних навыков и полных контрольных боёв.'+elo
 if(!noRegression)return 'Вариант не принят: целевой навык, победы, время сопоставимых побед или потери ухудшились в одном из режимов; либо доказательства неполны.'
 if(!ladderDone)return 'Вариант не принят: серия против лестницы не завершена; решение о приёмке не принято.'
 if(!eloPassed)return 'Вариант не принят: прирост Эло против лестницы не превышает погрешность измерения, не положителен на каждой валидационной карте или не проходит знаковый тест.'+elo
 if(!retained)return 'Вариант не принят: ухудшился ранее освоенный навык; прежнее поведение сохранено.'+elo
 return 'Вариант не принят: полные контрольные бои не подтвердили сохранение побед, их темпа и сопоставимых потерь, либо ещё не завершены.'+elo
}
