import type {AcademyVisualTrace,VisualFrame,VisualOrder} from '../src/game/academy/visual-trace'

/** Called on the archive's clone. Its entries and the stripped account are
 * written in the SAME guarded D1 transaction by archiveAcademyState. */
export function extractAcademyVisuals(state:any,entries:any[]):void{
 const seen=new WeakSet<object>()
 const walk=(node:any):void=>{
  if(!node||typeof node!=='object'||seen.has(node))return
  seen.add(node)
  if(node.format==='academy-visual-v1'){
   const trace=node as AcademyVisualTrace
   if(!trace.frames.length&&!trace.orders.length)return
   trace.ref??=crypto.randomUUID()
   let orders=trace.orders.slice()
   const append=(frames:VisualFrame[],batch:VisualOrder[])=>{
    // Normal decision rates are far below this bound. Split rather than drop.
    for(let offset=0;offset<Math.max(1,batch.length);offset+=400){
     const index=trace.chunks++
     entries.push({kind:'visual',id:`${trace.ref}:${index}`,at:0,payload:{format:trace.format,mapId:trace.mapId,seed:trace.seed,index,frames:offset?[]:frames,orders:batch.slice(offset,offset+400)}})
    }
   }
   const frameBatch=trace.sampleSeconds===.25?40:10
   for(let offset=0;offset<trace.frames.length;offset+=frameBatch){
    const frames=trace.frames.slice(offset,offset+frameBatch),until=frames.at(-1)!.seconds
    const count=orders.findIndex(order=>order.seconds>until),size=count<0?orders.length:count
    append(frames,orders.slice(0,size));orders=orders.slice(size)
   }
   if(orders.length)append([],orders)
   trace.frames=[];trace.orders=[];return
  }
  for(const [key,value] of Object.entries(node))if(!['game','bot','bots','opponent','brigade','control','base','candidate','policies'].includes(key))walk(value)
 }
 for(const key of ['jobs','benchmarks','tournaments','playerGames'])walk(state[key])
}

export async function readAcademyVisual(db:any,uid:string,ref:string,offset:number){
 if(!/^[a-zA-Z0-9-]{8,100}$/.test(ref)||!Number.isSafeInteger(offset)||offset<0||offset>100000)throw Object.assign(new Error('Неверный фрагмент учебного повтора'),{status:400})
 const ids=Array.from({length:6},(_,i)=>`${ref}:${offset+i}`)
 const rows=(await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='visual' AND id IN (SELECT value FROM json_each(?))").bind(uid,JSON.stringify(ids)).all()).results??[]
 const chunks=rows.map((row:any)=>JSON.parse(row.payload)).sort((a:any,b:any)=>a.index-b.index)
 return {chunks}
}
