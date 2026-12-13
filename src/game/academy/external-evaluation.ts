import {enemyDefaults,type EnemyTuning} from '../../core/enemy-ai'
import {deterministicHash} from '../../core/deterministic'
import {ACADEMY_RULES,tuningFingerprint,type CommanderId} from './domain'
import {advanceTournamentBout,startTournamentBout,type TournamentBoutCheckpoint,type TournamentFixture} from './benchmarks'
import {tacticalContentHash} from '../tactics/fingerprint'
import type {MapId} from '../../core/maps/types'

/** This corpus is created only after admission. Its results cannot pick a
 * candidate or change the strict admission gate; it measures external transfer. */
export interface ExternalEvaluation {
 defenseRules?:1|2;
 revision:1;id:string;commander:CommanderId;policyVersion:number;at:number;rulesVersion:string;scope:'battalion_1v1';purpose:'post_admission_only';
 baseline:EnemyTuning;candidate:EnemyTuning;opponents:Array<{id:string;policy:EnemyTuning}>;
 blocks:Array<{seed:number;mapId:MapId;opponent:number}>;excludedSeeds:number[];fingerprint:string;
 status:'queued'|'running'|'done'|'failed';completed:number;total:number;checkpoint?:TournamentBoutCheckpoint;
 results:Array<{index:number;block:number;side:'blue'|'red';variant:'baseline'|'candidate';winner:'blue'|'red'|'draw';endReason:string;seconds:number;losses:number;points:number;actions:string[]}>;error?:string;
}
const digest=(run:Omit<ExternalEvaluation,'fingerprint'>|ExternalEvaluation)=>tacticalContentHash([run.revision,run.id,run.commander,run.policyVersion,run.rulesVersion,run.scope,run.purpose,tuningFingerprint(run.baseline),tuningFingerprint(run.candidate),run.opponents.map(o=>[o.id,tuningFingerprint(o.policy)]),run.blocks,run.excludedSeeds,...(run.defenseRules?[run.defenseRules]:[])])
export function trainingSeedsForExternal(cp:{seeds:number[];kind:string;priorKinds:string[]}):number[]{return [...cp.seeds,...cp.priorKinds.flatMap(kind=>Array.from({length:4},(_,i)=>deterministicHash(cp.seeds[0],`regression:${kind}:${i}`))),...Array.from({length:2},(_,i)=>deterministicHash(cp.seeds[0],`battle:${cp.kind}:${i}`))]}
export function startExternalEvaluation(commander:CommanderId,policyVersion:number,baseline:EnemyTuning,candidate:EnemyTuning,excludedSeeds:number[],at:number):ExternalEvaluation{
 const id=`external:${commander}:${policyVersion}:${tacticalContentHash(tuningFingerprint(candidate)).slice(0,16)}`,base=enemyDefaults('exam')
 const opponents=[{id:'standard',policy:base},{id:'protected',policy:{...base,caution:85,reservePercent:35,rearDefense:90}},{id:'flanking',policy:{...base,flank:85,aggression:75,coordination:80}}]
 const excluded=[...new Set(excludedSeeds)],used=new Set(excluded),maps:MapId[]=['flat-v1','valley-v1','floodplain-v1','ravines-v1','mining-v1','highlands-v1']
 const blocks=maps.map((mapId,index)=>{let nonce=0,seed:number;do{seed=deterministicHash(0xe71a4,`${id}:external-v1:${index}:${nonce++}`)}while(used.has(seed));used.add(seed);return {seed,mapId,opponent:Math.floor(index/2)}})
 const run:Omit<ExternalEvaluation,'fingerprint'>={defenseRules:2,revision:1,id,commander,policyVersion,at,rulesVersion:ACADEMY_RULES,scope:'battalion_1v1',purpose:'post_admission_only',baseline:structuredClone(baseline),candidate:structuredClone(candidate),opponents,blocks,excludedSeeds:excluded,status:'queued',completed:0,total:blocks.length*4,results:[]}
 return {...run,fingerprint:digest(run)}
}
export function externalFixture(run:ExternalEvaluation,index=run.completed){
 const block=run.blocks[Math.floor(index/4)],side=index%4<2?'blue' as const:'red' as const,variant=index%2?'candidate' as const:'baseline' as const
 const opponent=run.commander==='enemy:8'?'friendly:8':'enemy:8',fixture:TournamentFixture={index,pair:Math.floor(index/2),leg:side==='blue'?0:1,seed:block.seed,mapId:block.mapId,blue:side==='blue'?run.commander:opponent,red:side==='red'?run.commander:opponent}
 return {block:Math.floor(index/4),side,variant,fixture,policies:{[run.commander]:run[variant],[opponent]:run.opponents[block.opponent].policy}}
}
export function advanceExternalEvaluation(input:ExternalEvaluation,ticks=1200,budgetMs=1500):ExternalEvaluation{
 const run=structuredClone(input)
 if(run.status==='done'||run.status==='failed')return run
 try{
  if(run.revision!==1||run.rulesVersion!==ACADEMY_RULES||run.fingerprint!==digest(run)||run.completed!==run.results.length||run.total!==run.blocks.length*4||run.completed>=run.total)throw Error('Сохранённый внешний контроль повреждён или относится к прежним правилам')
  const expected=externalFixture(run)
  if(run.checkpoint&&(JSON.stringify(run.checkpoint.fixture)!==JSON.stringify(expected.fixture)||(['blue','red'] as const).some(side=>tuningFingerprint(run.checkpoint!.policies[side])!==tuningFingerprint(expected.policies[expected.fixture[side]]))))throw Error('Состав внешнего матча изменён')
  const advanced=advanceTournamentBout(run.checkpoint??startTournamentBout(expected.fixture,expected.policies,'exam',run.defenseRules??0),Math.max(1,Math.min(2400,ticks)),Math.max(1,Math.min(1500,budgetMs)))
  run.status='running';run.checkpoint=advanced.checkpoint
  if(advanced.result){
   const result=advanced.result
   if(!result.winner||!['captured','destroyed','simultaneous','exhausted'].includes(result.endReason??''))throw Error('Внешний бой не имеет подлинного конечного исхода')
   run.results.push({index:run.completed,block:expected.block,side:expected.side,variant:expected.variant,winner:result.winner,endReason:result.endReason!,seconds:result.seconds,losses:result[expected.side].losses,points:result.winner==='draw'?.5:Number(result.winner===expected.side),actions:[...new Set((result.visual?.orders??[]).filter((o:any)=>o.side===expected.side).map((o:any)=>String(o.type??o.action?.type??'unknown')))]})
   run.completed++;delete run.checkpoint;if(run.completed===run.total)run.status='done'
  }
 }catch(error){run.status='failed';run.error=String((error as Error).message)}
 return run
}
/** Paired seed blocks, not correlated games, are the statistical observations.
 * Hoeffding's distribution-free interval is intentionally wide for six blocks. */
export function externalEvaluationSummary(run:ExternalEvaluation){
 const blocks=run.blocks.flatMap((_block,index)=>{
  const rows=run.results.filter(r=>r.block===index);if(rows.length!==4)return []
  return [rows.filter(r=>r.variant==='candidate').reduce((n,r)=>n+r.points,0)/2-rows.filter(r=>r.variant==='baseline').reduce((n,r)=>n+r.points,0)/2]
 }),effect=blocks.length?blocks.reduce((a,b)=>a+b,0)/blocks.length:null,radius=blocks.length?Math.sqrt(2*Math.log(40)/blocks.length):null
 return {id:run.id,commander:run.commander,policyVersion:run.policyVersion,status:run.status,scope:run.scope,purpose:run.purpose,completed:run.completed,total:run.total,independentSeedBlocks:blocks.length,requiredSeedBlocks:run.blocks.length,opponents:run.opponents.map(o=>o.id),effect,interval95:effect===null||radius===null?null:[Math.max(-1,effect-radius),Math.min(1,effect+radius)],intervalMethod:'paired-block Hoeffding; bounded score difference [-1,1]',actions:[...new Set(run.results.flatMap(r=>r.actions))],error:run.error??null,claim:'Внешний контроль 1×1. Не доказывает координацию полного фронта бригады и не изменяет допуск.'}
}
