import type {StoredBrigadeFrame} from './debrief'

type JsonPatch=[0,unknown]|[1,Record<string,JsonPatch>,string[]]|[2,number,Array<[number,JsonPatch]>]
/** Every window starts with a complete frame. Deltas refer only to the prior
 * frame inside this envelope, never a cached or unacknowledged HTTP response. */
export interface PackedBrigadeFrames {format:'brigade-frames-v1';rows:JsonPatch[]}
const safeKey=(key:string)=>key!=='__proto__'&&key!=='constructor'&&key!=='prototype'
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const MAX_ROWS=20000,MAX_EXPANDED_BYTES=8*1024*1024,MAX_NODES=200000
interface Difference {size:number;patch?:JsonPatch;patchSize:number}
/** Compute both JSON sizes in one traversal. Re-serializing every subtree here
 * turns a large live window into a visible main-thread pause. */
function difference(before:unknown,after:unknown,depth=0):Difference{
 if(before===after){const size=JSON.stringify(after).length;return {size,patchSize:0}}
 if(depth>=32||!before||!after||typeof before!=='object'||typeof after!=='object'){
  const size=JSON.stringify(after).length;return {size,patch:[0,after],patchSize:size+4}
 }
 let patch:JsonPatch,size=2,patchSize:number
 if(Array.isArray(before)&&Array.isArray(after)){
  const changes:Array<[number,JsonPatch]>=[];let changesSize=2
  for(let i=0;i<after.length;i++){
   const child=difference(before[i],after[i],depth+1);size+=child.size+Number(i>0)
   if(child.patch){changesSize+=3+String(i).length+child.patchSize+Number(changes.length>0);changes.push([i,child.patch])}
  }
  if(!changes.length&&before.length===after.length)return {size,patchSize:0}
  patch=[2,after.length,changes];patchSize=5+String(after.length).length+changesSize
 }else if(object(before)&&object(after)){
  const changes:Record<string,JsonPatch>={},removed:string[]=[];let changesSize=2,removedSize=2,n=0,changed=0
  for(const key of Object.keys(after)){
   if(!safeKey(key)){const size=JSON.stringify(after).length;return {size,patch:[0,after],patchSize:size+4}}
   const child=difference(before[key],after[key],depth+1),keySize=JSON.stringify(key).length
   size+=keySize+1+child.size+Number(n++>0)
   if(child.patch){changesSize+=keySize+1+child.patchSize+Number(changed++>0);changes[key]=child.patch}
  }
  for(const key of Object.keys(before))if(!Object.hasOwn(after,key)){
   if(!safeKey(key)){const size=JSON.stringify(after).length;return {size,patch:[0,after],patchSize:size+4}}
   removedSize+=JSON.stringify(key).length+Number(removed.length>0);removed.push(key)
  }
  if(!changed&&!removed.length)return {size,patchSize:0}
  patch=[1,changes,removed];patchSize=5+changesSize+removedSize
 }else{const size=JSON.stringify(after).length;return {size,patch:[0,after],patchSize:size+4}}
 return patchSize<size+4?{size,patch,patchSize}:{size,patch:[0,after],patchSize:size+4}
}

export function packBrigadeFrames(frames:StoredBrigadeFrame[]):StoredBrigadeFrame[]|PackedBrigadeFrames{
 if(frames.length<2||frames.length>MAX_ROWS)return frames
 // Normalise exactly once to the existing JSON transport contract. Undefined
 // optional members are absent; all emitted values are detached from live state.
 const serialized=JSON.stringify(frames)
 // Keep over-budget history in the pending queue; never send an envelope the
 // receiver would reject and force a host to reload an older checkpoint.
 if(new TextEncoder().encode(serialized).length>MAX_EXPANDED_BYTES)return frames
 const canonical=JSON.parse(serialized) as StoredBrigadeFrame[]
 const packed:PackedBrigadeFrames={format:'brigade-frames-v1',rows:canonical.map((frame,i)=>i?difference(canonical[i-1],frame).patch??[1,{},[]]:[0,frame])}
 return JSON.stringify(packed).length<serialized.length?packed:frames
}

export function unpackBrigadeFrames(value:unknown):StoredBrigadeFrame[]|null{
 if(Array.isArray(value))return value
 if(!object(value)||value.format!=='brigade-frames-v1'||!Array.isArray(value.rows)||value.rows.length>MAX_ROWS)return null
 let nodes=0
 const apply=(before:unknown,patch:unknown,depth=0):unknown=>{
  if(++nodes>MAX_NODES||depth>32||!Array.isArray(patch))throw Error('Invalid frame delta')
  if(patch[0]===0&&patch.length===2)return patch[1]
  if(patch[0]===1&&patch.length===3&&object(before)&&object(patch[1])&&Array.isArray(patch[2])){
   const next={...before}
   for(const key of patch[2]){if(typeof key!=='string'||!safeKey(key)||Object.hasOwn(patch[1],key))throw Error('Invalid removed field');delete next[key]}
   for(const [key,p] of Object.entries(patch[1])){if(!safeKey(key))throw Error('Invalid field');next[key]=apply(before[key],p,depth+1)}
   return next
  }
  if(patch[0]===2&&patch.length===3&&Array.isArray(before)&&Number.isSafeInteger(patch[1])&&patch[1]>=0&&patch[1]<=20000&&Array.isArray(patch[2])){
   const next=before.slice(0,patch[1]);let last=-1
   for(const entry of patch[2]){
    if(!Array.isArray(entry)||entry.length!==2||!Number.isSafeInteger(entry[0])||entry[0]<=last||entry[0]>=patch[1])throw Error('Invalid frame array')
    next[entry[0]]=apply(before[entry[0]],entry[1],depth+1);last=entry[0]
   }
   if(next.length!==patch[1])throw Error('Missing frame array values')
   for(let i=0;i<next.length;i++)if(!Object.hasOwn(next,i))throw Error('Sparse frame array')
   return next
  }
  throw Error('Invalid frame delta')
 }
 const frames:StoredBrigadeFrame[]=[]
 let previous:unknown,lastSeconds=-1,bytes=0
 try{
  for(const row of value.rows){
   const frame=apply(previous,row)
   if(!object(frame)||typeof frame.seconds!=='number'||!Number.isFinite(frame.seconds)||frame.seconds<lastSeconds||frame.seconds<0)return null
   // A small repeated-row input must not inflate into an unbounded allocation.
   bytes+=new TextEncoder().encode(JSON.stringify(frame)).byteLength
   if(bytes>MAX_EXPANDED_BYTES)return null
   frames.push(frame as unknown as StoredBrigadeFrame);previous=frame;lastSeconds=frame.seconds
  }
 }catch{return null}
 return frames
}
