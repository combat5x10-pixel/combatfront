import type {BrigadeRecording,StoredBrigadeFrame} from './debrief'

/** Archived frames are immutable. Consecutive frames can share district data
 * without losing any of the original timestamps, events or checkpoints. */
export interface RecordingParts {format:2;header:Blob;frames:Blob[];events:Blob[]}
type Fields=Record<string,unknown>
type Delta=[seconds:number,changed:Fields,removed?:string[]]

function equalField(a:unknown,b:unknown):boolean{
 if(a===b)return true
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
 if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>equalField(v,b[i]))
 const left=a as Fields,right=b as Fields,keys=Object.keys(left)
 return keys.length===Object.keys(right).length&&keys.every(k=>Object.hasOwn(right,k)&&equalField(left[k],right[k]))
}

async function encodeRows<T>(rows:T[],batch:number,encode:(row:T)=>unknown):Promise<Blob[]>{
 const parts:Blob[]=[]
 let lastYield=performance.now()
 for(let i=0;i<rows.length;i+=batch){
  parts.push(new Blob([JSON.stringify(rows.slice(i,i+batch).map(encode))]))
  if(performance.now()-lastYield>=6){
   await new Promise(resolve=>setTimeout(resolve,0));lastYield=performance.now()
  }
 }
 return parts
}
export async function packRecording(recording:BrigadeRecording):Promise<RecordingParts>{
 const {frames,events,...header}=recording
 let previous:Fields={}
 const frameParts=await encodeRows(frames,32,frame=>{
  const current=frame as unknown as Fields,changed:Fields={}
  for(const key of Object.keys(current))if(key!=='seconds'&&!equalField(current[key],previous[key]))changed[key]=current[key]
  const removed=Object.keys(previous).filter(k=>k!=='seconds'&&current[k]===undefined&&previous[k]!==undefined)
  previous=current
  return removed.length?[frame.seconds,changed,removed]:[frame.seconds,changed]
 })
 return {format:2,header:new Blob([JSON.stringify(header)]),frames:frameParts,events:await encodeRows(events,128,e=>e)}
}
export async function unpackRecording(parts:RecordingParts):Promise<BrigadeRecording>{
 const header=JSON.parse(await parts.header.text())
 const frames:StoredBrigadeFrame[]=[],events:BrigadeRecording['events']=[]
 let previous:Fields={}
 for(const part of parts.frames){
  for(const [seconds,changed,removed] of JSON.parse(await part.text()) as Delta[]){
   const frame={...previous,seconds} as Fields
   for(const [key,value] of Object.entries(changed)){
    const before=previous[key]
    // A changed district should not expand the eight unchanged districts.
    frame[key]=Array.isArray(value)&&Array.isArray(before)?value.map((v,i)=>equalField(v,before[i])?before[i]:v):value
   }
   for(const key of removed??[])delete frame[key]
   frames.push(frame as unknown as StoredBrigadeFrame);previous=frame
  }
 }
 for(const part of parts.events)for(const event of JSON.parse(await part.text()))events.push(event)
 return {...header,frames,events}
}
