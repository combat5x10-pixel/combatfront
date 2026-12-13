import type {Side} from '../../core/types'
import {buildBrigadeDebrief,type BrigadeRecording,type BrigadeDebrief,type BrigadeEvent} from './debrief'
import {buildBrigadeStrengthTimeline,compactStrengthTimeline,type StrengthTimeline} from '../strengthTimeline'
import type {BehaviorProvenance,CareerSkillCheck} from '../academy/provenance'
import {brigadeTacticalObservations,type TacticalObservation} from '../tactics/observations'
export interface StaffNote {id:string;at:number;text:string;source:string}
export interface StaffReport extends BrigadeDebrief {tacticalObservations?:Record<string,TacticalObservation>;tacticalExecution?:Record<string,import('../tactics/domain').TacticalMemory>;behaviorProvenance?:Record<string,BehaviorProvenance>;skillChecks?:Record<string,CareerSkillCheck[]>;syncWarning?:string;battleMode?:'battalion'|'brigade';experienceRevision?:number;strengthTimeline?:StrengthTimeline;enemyDebrief?:BrigadeDebrief;difficulty?:string;mapIds?:string[];id:string;side:Side;count:number;finishedAt:number;notes:StaffNote[];events:BrigadeEvent[]}
/** Keep evidence before shortening the report's event list. A missing threat
 * trace is not a successful lesson and cannot close a service case. */
export function brigadeBehaviorEvidence(recording:BrigadeRecording){
 const behaviorProvenance:Record<string,BehaviorProvenance>={},skillChecks:Record<string,CareerSkillCheck[]>={}
 for(const side of ['blue','red'] as const)for(const [index,proof] of Object.entries(recording.behaviorProvenance?.[side]??{})){
  if(!proof)continue
  behaviorProvenance[proof.commander]=proof
  if(!recording.winner||recording.startSeconds>.1||recording.droppedFrames||recording.droppedEvents)continue
  skillChecks[proof.commander]=[...(recording.commanderFieldObservations?.[side]?.[Number(index)]?.checks??[])]
  const sector=Number(index),threats=recording.events.filter(e=>e.side===side&&e.sector===sector&&e.kind==='decision'&&e.controllerDecision)
  const local=recording.sectors[side][sector]
  if(!threats.length||!local)continue
  skillChecks[proof.commander].push({kind:'rear',eligible:true,recurrence:local.gunLostAt!==null,evidenceIds:threats.slice(-8).map(e=>`event:${e.id}`),reason:local.gunLostAt!==null?'После зафиксированной угрозы орудие потеряно; требуется повторный разбор обстоятельств.':'Контроллер зафиксировал угрозу; орудие сохранилось до завершения боя. Это наблюдение результата, не доказательство единственной причины.'})
 }
 return {behaviorProvenance,skillChecks}
}
export function staffReport(recording:BrigadeRecording,side:Side,finishedAt=Date.now(),timeline=buildBrigadeStrengthTimeline(recording)):StaffReport {
 const report=buildBrigadeDebrief(recording,side)
 return {...report,tacticalObservations:brigadeTacticalObservations(recording),tacticalExecution:recording.tacticalExecution,...brigadeBehaviorEvidence(recording),experienceRevision:1,...(recording.frames.length?{strengthTimeline:compactStrengthTimeline(timeline)}:{}),enemyDebrief:{...buildBrigadeDebrief(recording,side==='blue'?'red':'blue',report.operationAnalysis),operationAnalysis:undefined,terrainEvidence:undefined},difficulty:recording.config.difficulty,mapIds:recording.mapIds,id:recording.archiveId,side,count:recording.config.count,finishedAt,notes:[],events:recording.events.filter(e=>e.kind!=='force'&&e.kind!=='terrain'&&(e.kind!=='command'||e.actor==='brigade')).slice(-500).map(e=>({...e}))}
}
