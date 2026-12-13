import type {BattleRecord,ReplayRecording} from '../../types'
import type {BrigadeRecording} from '../brigade/debrief'
import type {TacticalMemory} from './domain'

/** A live concern can request a controlled recheck; it never proves that the
 * tactic caused a defeat. No comparison is inferred from unrelated battles. */
export interface TacticalObservation {revision:1;planId:string;version:number;mapId:string;complete:true;concern:'terminal_gun_loss';evidenceIds:string[]}
function trace(memory:TacticalMemory|undefined){return !!memory&&memory.dropped===0&&memory.events.length>0&&memory.events.every(e=>e.planId===memory.planId&&e.version===memory.version)&&memory.events.some(e=>e.status==='ordered'&&e.action)}
export function battalionTacticalObservations(record:BattleRecord,recording:ReplayRecording|null):Record<string,TacticalObservation>{
 const out:Record<string,TacticalObservation>={}
 if(!recording?.authoritative||recording.recoveredFromSeconds!==undefined||!['captured','destroyed','simultaneous','exhausted'].includes(record.reason)||!recording.frames.length||recording.frames[0].seconds>.1||(recording.frames.at(-1)?.seconds??0)<record.durationSeconds-.2)return out
 const final=recording.frames.at(-1)!
 for(const [commander,memory] of Object.entries(recording.tacticalExecution??{})){
  if(!trace(memory)||!memory.side)continue
  const gun=final.artillery.find(g=>g.side===memory.side)
  if(!gun||gun.hp>0)continue
  out[commander]={revision:1,planId:memory.planId,version:memory.version,mapId:record.mapId,complete:true,concern:'terminal_gun_loss',evidenceIds:[`frame:${final.tick}`]}
 }
 return out
}
export function brigadeTacticalObservations(recording:BrigadeRecording):Record<string,TacticalObservation>{
 const out:Record<string,TacticalObservation>={}
 if(!recording.winner||recording.startSeconds>.1||recording.droppedFrames||recording.droppedEvents||recording.droppedCommands)return out
 for(const [commander,memory] of Object.entries(recording.tacticalExecution??{})){
  if(!trace(memory)||!memory.side||!Number.isInteger(memory.sector))continue
  const sector=memory.sector!,local=recording.sectors[memory.side]?.[sector]
  if(!local||local.gunLostAt===null||local.lastGunHp>0)continue
  out[commander]={revision:1,planId:memory.planId,version:memory.version,mapId:recording.mapIds[sector],complete:true,concern:'terminal_gun_loss',evidenceIds:[`sector:${sector}:gun-lost:${local.gunLostAt}`]}
 }
 return out
}
