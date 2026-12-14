import type {BattleRecord,ReplayRecording} from '../../types'
import {isFieldRulesMode,type FieldRulesMode} from '../../core/types'

export interface BattleComparisonContext {revision:1;mode:'battalion';mapId:string;mapRevision:number;rulesRevision:number;protocolRevision:number;terrainRules:number;logisticsRules:number;side:'blue'|'red';difficulty:string;opponentId:string;opponentPolicy:string;seed?:number;fieldRules?:FieldRulesMode}
export interface ComparisonObservation {id:string;at:number;outcome:string;losses?:number;reportId?:string;reportSource?:'reports'|'enemy-reports';comparisonContext?:BattleComparisonContext}
export function comparisonContext(value:unknown):BattleComparisonContext|undefined{
 const v=value as BattleComparisonContext|undefined
 if(!v||v.revision!==1||v.mode!=='battalion'||!['blue','red'].includes(v.side))return
 if(['mapRevision','rulesRevision','protocolRevision','terrainRules','logisticsRules'].some(k=>!Number.isInteger((v as any)[k])||(v as any)[k]<1))return
 if(v.fieldRules!==undefined&&!isFieldRulesMode(v.fieldRules))return
 if(['mapId','difficulty','opponentId','opponentPolicy'].some(k=>typeof (v as any)[k]!=='string'||!(v as any)[k].trim()||(v as any)[k]==='unknown'))return
 return {...v}
}
/** Context comes only from a complete authoritative recording. Never stamp an
 * old record with today's rules or infer a fixed opponent policy from its name. */
export function battleComparisonContexts(record:BattleRecord,recording:ReplayRecording|null){
 if(!['victory','defeat'].includes(record.outcome)||!['captured','destroyed'].includes(record.reason)||!recording?.frames||recording.frames.length<2||record.mode!=='training'||!/^((friendly|enemy):[0-8])$/.test(record.academyCommanderId??'')||!recording?.authoritative||recording.recoveredFromSeconds!==undefined||recording.frames[0]?.seconds>.1||(recording.frames.at(-1)?.seconds??0)<record.durationSeconds-.2)return undefined
 const common={revision:1 as const,mode:'battalion' as const,mapId:recording.mapId,mapRevision:recording.mapRevision!,rulesRevision:recording.rulesRevision!,protocolRevision:recording.protocolRevision!,terrainRules:recording.terrainRules!,logisticsRules:recording.logisticsRules!,difficulty:record.difficulty??'unknown',seed:recording.seed,...(recording.fieldRules?{fieldRules:recording.fieldRules}:{})}
 const proof=record.behaviorProvenance??recording.behaviorProvenance
 const opponent=proof&&proof.commander===record.academyCommanderId&&!proof.projected&&!proof.mixed&&proof.executionFingerprint?proof.executionFingerprint:undefined
 const player=opponent?comparisonContext({...common,side:record.side,opponentId:record.academyCommanderId,opponentPolicy:opponent}):undefined
 const commander=comparisonContext({...common,side:record.side==='blue'?'red':'blue',opponentId:'account-player',opponentPolicy:'human-decisions'})
 return player||commander?{player,commanders:commander?{[record.academyCommanderId!]:commander}:{}}:undefined
}
/** Descriptive comparison only: matching recorded conditions do not establish
 * causation or control changing human decisions/random initial conditions. */
export function comparableBattleGroups(observations:ComparisonObservation[]){
 const unique=[...new Map(observations.map(e=>[`${e.reportSource??''}:${e.reportId??e.id}`,e])).values()]
 const groups=new Map<string,{context:BattleComparisonContext;events:ComparisonObservation[]}>();let unavailable=0
 for(const e of unique){const c=comparisonContext(e.comparisonContext)
  if(!c||!Number.isFinite(e.at)||e.at<=0||!['victory','defeat'].includes(e.outcome)||typeof e.losses!=='number'||!Number.isFinite(e.losses)||e.losses<0){unavailable++;continue}
  const key=JSON.stringify([c.mode,c.mapId,c.mapRevision,c.rulesRevision,c.protocolRevision,c.terrainRules,c.logisticsRules,c.fieldRules??'classic',c.side,c.difficulty,c.opponentId,c.opponentPolicy])
  const group=groups.get(key)??{context:c,events:[]};group.events.push(e);groups.set(key,group)
 }
 const result=[...groups.values()].flatMap(g=>{
  if(g.events.length<4)return []
  const ordered=g.events.sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id)),half=Math.floor(ordered.length/2),before=ordered.slice(0,half),after=ordered.slice(-half)
  // No artificial chronological split when timestamps cannot distinguish windows.
  if(before.at(-1)!.at>=after[0].at)return []
  const summary=(rows:ComparisonObservation[])=>({count:rows.length,wins:rows.filter(e=>e.outcome==='victory').length,losses:rows.reduce((n,e)=>n+e.losses!,0)/rows.length,events:rows})
  return [{context:g.context,before:summary(before),after:summary(after),at:after.at(-1)!.at}]
 }).sort((a,b)=>b.at-a.at)
 return {groups:result,unavailable,insufficient:unique.length-unavailable-result.reduce((n,g)=>n+g.before.count+g.after.count,0)}
}
