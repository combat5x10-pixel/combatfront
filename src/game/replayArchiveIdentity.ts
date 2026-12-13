/** Strong immutable transfer identity without cloning a whole multi-district
 * tape. Hash a bounded byte stream in a SHA-256 chain and yield between batches.
 * A changed order, completeness flag or frame creates a different generation. */
export async function replayArchiveIdentity(frames:readonly unknown[],events:readonly unknown[],context:unknown,check:()=>void=()=>{}):Promise<string>{
 const encoder=new TextEncoder(),buffer=new Uint8Array(256*1024)
 let chain=new Uint8Array(32),used=0,started=performance.now()
 const flush=async()=>{
  if(!used)return
  check()
  const block=new Uint8Array(chain.length+used);block.set(chain);block.set(buffer.subarray(0,used),chain.length)
  chain=new Uint8Array(await crypto.subtle.digest('SHA-256',block));used=0
  check()
 }
 function* records(){yield context;yield ['frames',frames.length];yield* frames;yield ['events',events.length];yield* events;yield ['end']}
 for(const record of records()){
  check()
  const bytes=encoder.encode((JSON.stringify(record)??'null')+'\n')
  for(let offset=0;offset<bytes.length;){
   const count=Math.min(buffer.length-used,bytes.length-offset);buffer.set(bytes.subarray(offset,offset+count),used);used+=count;offset+=count
   if(used===buffer.length)await flush()
  }
  if(performance.now()-started>=6){await new Promise(resolve=>setTimeout(resolve,0));check();started=performance.now()}
 }
 await flush()
 return Array.from(chain,byte=>byte.toString(16).padStart(2,'0')).join('')
}
