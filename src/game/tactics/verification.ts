import { localeTag } from '../../i18n'
import {BRIGADE_TACTICAL_RULES} from '../brigade/policy'
import {enemyDefaults,type EnemyTuning} from '../../core/enemy-ai'
import {deterministicHash} from '../../core/deterministic'
import type {MapId,Side} from '../../core/types'
import {emptyBriefing} from '../brigade/briefing'
import {tickBattalion} from '../brigade/battalion-ai'
import type {BrigadeState} from '../brigade/model'
import {ACADEMY_RULES,tuningFingerprint,type TrialMetric,type VerificationCheck} from '../academy/domain'
import {startTournamentBout,advanceTournamentBout,type TournamentBoutCheckpoint,type TournamentBout} from '../academy/benchmarks'
import {validateTactic,type TacticalPlan} from './domain'
import {tacticalContentHash} from './fingerprint'

export interface TacticTrial {beforeVisual?:import('../academy/visual-trace').AcademyVisualTrace;afterVisual?:import('../academy/visual-trace').AcademyVisualTrace;beforeExecution?:import('./domain').TacticalMemory;afterExecution?:import('./domain').TacticalMemory;index:number;seed:number;mapId:MapId;side:Side;holdout:boolean;before:TrialMetric;after:TrialMetric;beforeSeconds:number;afterSeconds:number;beforeEnd:string;afterEnd:string}
export interface TacticVerificationResult {defenseRules?:0|1|2;stoppedAfterPair?:number;accepted:boolean;reason:string;checks:VerificationCheck[];improvedPairs:number;pairs:number;engineRules:string;scope:'battalion'|'brigade_sector'}
export interface TacticVerificationCheckpoint {
 brigadePolicyRevision?:0|1;defenseRules?:1|2;
 revision:1;reviewOf?:string;observationIds?:string[];engineRules:string;base:TacticalPlan;candidate:TacticalPlan;tuning:EnemyTuning;opponent:EnemyTuning;baselineFingerprint:string;fingerprint:string;
 fixtures:Array<{index:number;seed:number;mapId:MapId;side:Side;holdout:boolean}>;rows:TacticTrial[];
 startedScenarios:number;completedScenarios:number;
 active?:{variant:'before'|'after';bout:TournamentBoutCheckpoint;brigade?:BrigadeState};
 pendingBefore?:{metric:TrialMetric;seconds:number;end:string;visual?:import('../academy/visual-trace').AcademyVisualTrace;execution?:import('./domain').TacticalMemory};result?:TacticVerificationResult
}
const fingerprint=(cp:Omit<TacticVerificationCheckpoint,'fingerprint'>)=>tacticalContentHash([cp.revision,cp.engineRules,cp.base,cp.candidate,cp.tuning,cp.opponent,cp.fixtures,...(cp.reviewOf?[cp.reviewOf,cp.observationIds]:[]),...(cp.brigadePolicyRevision!==undefined?[cp.brigadePolicyRevision]:[]),...(cp.defenseRules!==undefined?[cp.defenseRules]:[])])
/** Frozen corpus belongs to the baseline, never the proposed candidate. Full
 * matches use normal victory/reserves and a separate holdout half. */
export function startTacticVerification(base:TacticalPlan,candidate:TacticalPlan,tuning:EnemyTuning):TacticVerificationCheckpoint{
 base=validateTactic(structuredClone(base));candidate=validateTactic(structuredClone(candidate))
 if(base.commander!==candidate.commander||base.mode!==candidate.mode||base.mapId!==candidate.mapId)throw new Error('Проверка должна сохранять командира, режим и карту исходной тактики.')
 const {tacticalPlans:_plans,...numeric}=tuning
 const seed=deterministicHash(0x819,'tactic-v1:'+tacticalContentHash([base,numeric,ACADEMY_RULES]))
 const maps:MapId[]=base.mapId==='any'?['flat-v1','mining-v1','valley-v1','highlands-v1']:[base.mapId as MapId]
 const cp:Omit<TacticVerificationCheckpoint,'fingerprint'>={defenseRules:2,brigadePolicyRevision:BRIGADE_TACTICAL_RULES,revision:1,engineRules:ACADEMY_RULES,base,candidate,tuning:structuredClone(numeric),opponent:enemyDefaults('exam'),baselineFingerprint:tuningFingerprint(numeric),fixtures:Array.from({length:8},(_,i)=>({index:i,seed:deterministicHash(seed,`pair:${Math.floor(i/2)}`),mapId:maps[Math.floor(i/2)%maps.length],side:i%2?'blue':'red',holdout:i>=4})),rows:[],startedScenarios:0,completedScenarios:0}
 return {...cp,fingerprint:fingerprint(cp)}
}
function check(code:string,scope:string,actual:number,required:number,comparison:VerificationCheck['comparison'],before?:number):VerificationCheck{return {code,scope,actual,required,comparison,...(before===undefined?{}:{before}),passed:comparison==='eq'?actual===required:comparison==='gte'?actual>=required:actual<=required}}
/** Safety is checked for every paired game; gains cannot hide a regressed map.
 * This proves one commander's full scenario in its declared execution scope,
 * not a nine-sector brigade or victory causation in arbitrary later battles. */
export function tacticVerificationResult(cp:TacticVerificationCheckpoint):TacticVerificationResult{
 const checks:VerificationCheck[]=[check('completed_pairs','suite',cp.rows.length,8,'eq'),check('fixture_identity','suite',cp.rows.filter((r,i)=>r.index===i&&r.seed===cp.fixtures[i]?.seed&&r.side===cp.fixtures[i]?.side&&r.mapId===cp.fixtures[i]?.mapId&&r.holdout===cp.fixtures[i]?.holdout).length,8,'eq')]
 const improved=(r:TacticTrial)=>r.after.won>r.before.won||r.after.defeats<r.before.defeats||r.after.gunLost<r.before.gunLost||r.after.won===r.before.won&&r.after.defeats===r.before.defeats&&(r.after.losses<r.before.losses-.01||r.after.won===1&&r.afterSeconds<r.beforeSeconds-.05)
 for(const r of cp.rows){const scope=`${r.holdout?'holdout':'training'}:${r.index}`
  checks.push(check('wins',scope,r.after.won,r.before.won,'gte',r.before.won),check('defeats',scope,r.after.defeats,r.before.defeats,'lte',r.before.defeats),check('gun_losses',scope,r.after.gunLost,r.before.gunLost,'lte',r.before.gunLost),check('execution_errors',scope,r.after.errors,0,'eq'))
  if(r.before.won===r.after.won&&r.before.defeats===r.after.defeats&&r.before.gunLost===r.after.gunLost)checks.push(check('comparable_losses',scope,r.after.losses,r.before.losses+.01,'lte',r.before.losses))
  if(r.before.won===1&&r.after.won===1)checks.push(check('comparable_victory_seconds',scope,r.afterSeconds,r.beforeSeconds+.05,'lte',r.beforeSeconds))
  checks.push(check('finite_metrics',scope,Number([r.before,r.after].every(m=>['losses','gunLost','won','defeats','errors'].every(k=>Number.isFinite((m as any)[k])&&(m as any)[k]>=0))&&Number.isFinite(r.beforeSeconds)&&r.beforeSeconds>0&&Number.isFinite(r.afterSeconds)&&r.afterSeconds>0),1,'eq'))
  if(r.holdout)checks.push(check('execution_observed',scope,Number(r.afterExecution?.planId===cp.candidate.id&&r.afterExecution?.version===cp.candidate.version&&r.afterExecution?.events.some(e=>e.status==='ordered'&&e.action)),1,'eq'))
  checks.push(check('terminal_evidence',scope,Number(['captured','destroyed','simultaneous','exhausted'].includes(r.beforeEnd)&&['captured','destroyed','simultaneous','exhausted'].includes(r.afterEnd)),1,'eq'))
 }
 const holdout=cp.rows.filter(r=>r.holdout),improvedPairs=holdout.filter(improved).length
 checks.push(check('holdout_pairs','holdout',holdout.length,4,'eq'),check('improved_pairs','holdout',improvedPairs,2,'gte'))
 for(const side of ['blue','red'] as const)checks.push(check('side_improvement',side,holdout.filter(r=>r.side===side&&improved(r)).length,1,'gte'))
 const accepted=checks.every(c=>c.passed),failed=checks.filter(c=>!c.passed)
 return {defenseRules:cp.defenseRules??0,accepted,checks,improvedPairs,pairs:cp.rows.length,engineRules:cp.engineRules,scope:cp.base.mode==='brigade'?'brigade_sector':'battalion',reason:cp.rows.length!==8?'Полные парные бои ещё не завершены; назначение тактики запрещено.':accepted?'Сценарий улучшил результаты независимых полных боёв за обе стороны без ухудшения критических показателей.':`Сценарий не принят: ${failed.map(c=>`${c.scope}/${c.code}: ${c.actual} (${c.comparison} ${c.required})`).join('; ')}`}
}
/** Every critical condition is required in every pair. A completed, valid
 * counterexample cannot be repaired by winning any of the remaining pairs. */
export function conclusiveTacticRejection(cp:TacticVerificationCheckpoint):TacticVerificationResult|undefined {
 if(cp.reviewOf||cp.rows.length===0||cp.rows.length>=8||cp.revision!==1||cp.engineRules!==ACADEMY_RULES||cp.fingerprint!==fingerprint(cp))return
 const proof=tacticVerificationResult(cp)
 const matched=proof.checks.find(c=>c.code==='fixture_identity')?.actual
 if(matched!==cp.rows.length||proof.checks.some(c=>['finite_metrics','terminal_evidence'].includes(c.code)&&!c.passed))return
 const labels:Record<string,string>={wins:'победа',defeats:'поражение',gun_losses:'потеря орудия',comparable_losses:'потери при одинаковом исходе',comparable_victory_seconds:'время победы',execution_errors:'ошибки исполнения'}
 const failed=proof.checks.find(c=>!c.passed&&Object.hasOwn(labels,c.code))
 if(!failed)return
 const index=Number(failed.scope.split(':')[1]),pair=cp.rows[index]
 const metric=(n:number)=>Number(n.toFixed(2)).toLocaleString(localeTag())
 const comparison=failed.before===undefined?'значение '+metric(failed.actual)+' при пределе '+metric(failed.required):metric(failed.before)+' → '+metric(failed.actual)
 return {...proof,accepted:false,stoppedAfterPair:index+1,reason:'Пара '+(index+1)+', '+(pair.side==='blue'?'за синих':'за красных')+' — '+labels[failed.code]+': '+comparison+'. Проверка завершена досрочно. Действующая тактика сохранена.',checks:proof.checks.filter(c=>c.scope!=='suite'&&c.scope!=='holdout'&&c.scope!=='blue'&&c.scope!=='red')}
}
function brigadeAdapter(bout:TournamentBoutCheckpoint,policyRevision=0):BrigadeState{
 const briefings={blue:emptyBriefing(),red:emptyBriefing()}
 for(const side of ['blue','red'] as const)briefings[side].group={...bout.policies[side],attackPercent:50}
 return {revision:1,config:{...(bout.bots.blue.defenseRules?{defenseRules:bout.bots.blue.defenseRules}:{}),...(policyRevision===1?{tacticalRules:BRIGADE_TACTICAL_RULES}:{}),count:9,seed:bout.fixture.seed,difficulty:'exam',officers:'ai',terrainRules:2,briefings},time:0,tick:0,sequence:0,winner:null,lostSectors:[],nextCommander:12,reserve:{blue:Array(9).fill(0),red:Array(9).fill(0)},convoys:[],transfers:[],notices:[],sectors:Array.from({length:9},()=>({game:bout.game,orders:{blue:{},red:{}},logistics:{},nextAction:{blue:0,red:0},doctrine:{blue:{...bout.policies.blue,attackPercent:50},red:{...bout.policies.red,attackPercent:50}}}))}
}
/** One persisted step, at most one new simulation and 1200 engine ticks. No
 * duration is a match result. Caller reserves compute only when starting one. */
export function advanceTacticVerification(input:TacticVerificationCheckpoint,options:{maxTicks?:number;budgetMs?:number;maxNewScenarios?:number}={}):TacticVerificationCheckpoint{
 if(input.revision!==1||input.engineRules!==ACADEMY_RULES||input.fingerprint!==fingerprint(input)||input.rows.length>8)throw new Error('Исходная тактика или правила проверки изменились; результаты нельзя объединять.')
 const cp=structuredClone(input)
 if(cp.result)return cp
 if(cp.rows.length===8){cp.result=tacticVerificationResult(cp);return cp}
 const fixture=cp.fixtures[cp.rows.length]
 if(!cp.active){
  if((options.maxNewScenarios??1)<1)return cp
  const variant=cp.pendingBefore?'after':'before',plan=structuredClone(variant==='before'?cp.base:cp.candidate)
  // Assignment is only inside this isolated verification copy.
  plan.status='assigned'
  const policy={...cp.tuning,...plan.settings,tacticalPlans:[plan]},f={index:fixture.index,pair:fixture.index,leg:0 as const,seed:fixture.seed,mapId:fixture.mapId,blue:'friendly:0' as const,red:'enemy:0' as const}
  const bout=startTournamentBout(f,{'friendly:0':fixture.side==='blue'?policy:cp.opponent,'enemy:0':fixture.side==='red'?policy:cp.opponent},'exam',cp.defenseRules??0)
  cp.active={variant,bout,...(plan.mode==='brigade'?{brigade:brigadeAdapter(bout,cp.brigadePolicyRevision??0)}:{})};cp.startedScenarios++
 }
 const active=cp.active,brigade=active.brigade
 if(Object.values(active.bout.bots).some(b=>b.defenseRules!==cp.defenseRules)||brigade&&brigade.config.defenseRules!==cp.defenseRules)throw new Error('Исполнитель обороны изменился внутри проверки')
 if(brigade&&(brigade.config.tacticalRules??0)!==(cp.brigadePolicyRevision??0))throw new Error('Версия бригадного исполнителя изменилась внутри проверки')
 const advance=advanceTournamentBout(active.bout,Math.max(1,Math.min(1200,Math.floor(options.maxTicks??1200))),Math.max(1,Math.min(1500,options.budgetMs??1500)),brigade?(game,_bot,side)=>{
  brigade.time=game.time;brigade.tick=game.tick;for(const s of brigade.sectors)s.game=game
  return tickBattalion(brigade,4,side,{record:false,trainingTuning:active.bout.policies[side]})
 }:undefined)
 active.bout=advance.checkpoint
 if(brigade)for(const sector of brigade.sectors)delete (sector as Partial<typeof sector>).game
 if(!advance.result)return cp
 const result:TournamentBout=advance.result,metric=result[fixture.side],seconds=result.seconds!,end=result.endReason!
 const execution=brigade?(brigade.sectors[4] as any).bots?.[fixture.side]?.tactics:active.bout.bots[fixture.side].tactics
 cp.completedScenarios++
 if(active.variant==='before')cp.pendingBefore={metric,seconds,end,visual:result.visual,execution:execution?structuredClone(execution):undefined}
 else{if(!cp.pendingBefore)throw new Error('Отсутствует исходная половина парного боя');cp.rows.push({...fixture,before:cp.pendingBefore.metric,after:metric,beforeSeconds:cp.pendingBefore.seconds,afterSeconds:seconds,beforeEnd:cp.pendingBefore.end,afterEnd:end,beforeVisual:cp.pendingBefore.visual,afterVisual:result.visual,beforeExecution:cp.pendingBefore.execution,afterExecution:execution?structuredClone(execution):undefined});delete cp.pendingBefore}
 delete cp.active
 if(cp.rows.length===8)cp.result=tacticVerificationResult(cp)
 return cp
}

/** Live recurrences are a trigger, never comparative proof. Freeze a fresh
 * independent corpus from the accepted proof and qualified report identities.
 * Its seeds are chosen before running either policy and survive every retry. */
export function startTacticRecheck(accepted:TacticVerificationCheckpoint,observationIds:string[]):TacticVerificationCheckpoint{
 if(accepted.fingerprint!==fingerprint(accepted)||accepted.engineRules!==ACADEMY_RULES||!accepted.result?.accepted||accepted.active||accepted.pendingBefore||!tacticVerificationResult(accepted).accepted)throw new Error('Исходная проверка тактики не подтверждена или относится к другим правилам.')
 if(!Array.isArray(observationIds)||observationIds.some(id=>typeof id!=='string'||!id||id.length>200))throw new Error('Неверные ссылки на наблюдения.')
 const ids=[...new Set(observationIds)].sort()
 if(ids.length<2||ids.length>8)throw new Error('Повторная проверка требует от двух до восьми различных подтверждённых наблюдений.')
 const cp=startTacticVerification(accepted.base,accepted.candidate,accepted.tuning)
 cp.reviewOf=accepted.fingerprint;cp.observationIds=ids
 const seed=deterministicHash(0x829,JSON.stringify(['post-live:1',accepted.fingerprint,ids]))
 cp.fixtures=cp.fixtures.map((f,i)=>({...f,seed:deterministicHash(seed,`pair:${Math.floor(i/2)}`)}))
 cp.fingerprint=fingerprint(cp)
 return cp
}
/** Fail closed: missing evidence, stale rules, an unexecuted branch or merely
 * absent improvement never count as a confirmed regression. Only completed
 * paired games with worse critical facts can authorize a server-side rollback. */
export function tacticRegressionEvidence(cp:TacticVerificationCheckpoint){
 const pending={confirmed:false,complete:false,failures:[] as VerificationCheck[]}
 if(!cp.reviewOf||cp.engineRules!==ACADEMY_RULES||cp.fingerprint!==fingerprint(cp)||cp.rows.length!==8||cp.active||cp.pendingBefore)return pending
 const proof=tacticVerificationResult(cp)
 const integrity=new Set(['completed_pairs','fixture_identity','finite_metrics','terminal_evidence','holdout_pairs'])
 if(proof.checks.some(c=>integrity.has(c.code)&&!c.passed))return pending
 const critical=new Set(['wins','defeats','gun_losses','comparable_losses','comparable_victory_seconds','execution_errors'])
 const failures=proof.checks.filter(c=>critical.has(c.code)&&!c.passed&&cp.rows.some(r=>c.scope===`${r.holdout?'holdout':'training'}:${r.index}`&&r.afterExecution?.planId===cp.candidate.id&&r.afterExecution?.version===cp.candidate.version&&r.afterExecution.events.some(e=>e.status==='ordered'&&e.action)))
 return {confirmed:failures.length>0,complete:true,failures}
}
