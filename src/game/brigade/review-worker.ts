import {unpackRecording,type RecordingParts} from './recording-parts'
import {staffReport} from './staff-report'
import {buildBrigadeStrengthTimeline} from '../strengthTimeline'
import type {Side} from '../../core/types'

self.onmessage=async({data}:{data:{parts:RecordingParts;side:Side;finishedAt:number}})=>{
 try{
  const recording=await unpackRecording(data.parts)
  const timeline=buildBrigadeStrengthTimeline(recording)
  const report=staffReport(recording,data.side,data.finishedAt,timeline)
  self.postMessage({review:{report,timeline}})
 }catch{self.postMessage({error:'Не удалось подготовить разбор боя.'})}
}
