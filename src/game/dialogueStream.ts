export interface DraftReply {officer:string;text:string}

/** Only a final result means success; partial text never changes commands. */
export async function consumeDialogue<T>(response:Response,onDraft:(replies:DraftReply[])=>void):Promise<T>{
 const reader=response.body!.getReader(),decoder=new TextDecoder();let buffer='',result:T|undefined,complete=false
 const accept=(line:string)=>{if(!line.trim())return;const event=JSON.parse(line);if(event.type==='error')throw Object.assign(new Error(event.error),{status:event.status,saved:event.saved,accepted:event.accepted});if(event.type==='draft')onDraft(event.replies);if(event.type==='result'){result=event.result;complete=true}}
 try{
  while(true){const {done,value}=await reader.read();buffer+=decoder.decode(value,{stream:!done});if(buffer.length>1000000)throw new Error('Ответ слишком большой');let end;while((end=buffer.indexOf('\n'))>=0){accept(buffer.slice(0,end));buffer=buffer.slice(end+1);if(complete)return result!}if(done)break}
  if(buffer)accept(buffer)
  if(!complete)throw new Error('Ответ прервался. Проверьте архив переписки перед повторной отправкой.')
  return result!
 }finally{
  // The terminal event is the receipt. A proxy or a stalled cancellation must
  // never make a completed conversation wait for transport EOF.
  void reader.cancel().catch(()=>{});reader.releaseLock()
 }
}
