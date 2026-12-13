import type {Side} from '../../core/types'
import type {StrengthTimeline} from '../strengthTimeline'
import type {StaffReport} from './staff-report'
import type {RecordingParts} from './recording-parts'
import reviewWorkerUrl from './review-worker-url'

export interface PreparedReview {report:StaffReport;timeline:StrengthTimeline}

export function prepareBrigadeReview(parts:RecordingParts,side:Side,finishedAt:number):Promise<PreparedReview>{
 return new Promise((resolve,reject)=>{
  const worker=new Worker(reviewWorkerUrl,{type:'module'})
  const fail=()=>{worker.terminate();reject(new Error('Не удалось подготовить разбор боя.'))}
  worker.onerror=fail;worker.onmessageerror=fail
  worker.onmessage=({data})=>{if(!data.review){fail();return}worker.terminate();resolve(data.review)}
  try{worker.postMessage({parts,side,finishedAt})}catch{fail()}
 })
}
