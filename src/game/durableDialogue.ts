import {brigadeApi} from './brigade/network'
import type {DraftReply} from './dialogueStream'
import {withRequestDeadline} from './requestDeadline'

type Turn<T>={state:string;draft:DraftReply[];result:T|null;error:string|null}
type Api=(path:string,body?:unknown,timeout?:number,onDraft?:(r:DraftReply[])=>void,signal?:AbortSignal)=>Promise<any>
export function dialogueThread(code:string,body:any):string{return code==='advisor'?'brigade:'+body.thread:`enemy:${body.mode}:${body.difficulty}:${body.officer}`}
function pause(ms:number,signal?:AbortSignal):Promise<void>{return new Promise((resolve,reject)=>{
 if(signal?.aborted){reject(signal.reason);return}
 const finish=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);resolve()}
 const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(signal?.reason)}
 const timer=setTimeout(finish,ms);signal?.addEventListener('abort',abort,{once:true})
})}

/** Reconnect by receipt, never rerun a paid generation or reapply an order. */
export async function recoverDialogue<T>(thread:string,requestId:string,onDraft:(r:DraftReply[])=>void,onStatus:(text:string)=>void=()=>{},api:Api=brigadeApi,signal?:AbortSignal):Promise<T>{
 const start=Date.now();let failures=0,saved=false
 while(Date.now()-start<110000){
  let turn:Turn<T>
  try{turn=await withRequestDeadline(s=>api('chat-archive?'+new URLSearchParams({thread,requestId}),undefined,12000,undefined,s),12000,signal);failures=0}
  catch(e){signal?.throwIfAborted();if([401,403].includes((e as any).status))throw e;if(++failures>=4)throw Object.assign(new Error('Связь пока недоступна. Сообщение не отправляется повторно; ответ можно проверить в архиве.'),{saved});await pause(Math.min(8000,1000*2**failures),signal);continue}
  saved=true
  if(turn.draft?.length)onDraft(turn.draft)
  if(turn.state==='complete'&&turn.result)return turn.result
  if(turn.state!=='pending')throw Object.assign(new Error(turn.error??'Ответ не завершён. Полученные сообщения сохранены.'),{saved:true})
  onStatus('Сообщение сохранено. Штаб готовит ответ; можно читать архив и писать следующий черновик.')
  await pause(2000,signal)
 }
 throw Object.assign(new Error('Полученная часть ответа сохранена. Завершение можно проверить, снова открыв этот чат.'),{saved})
}

export async function sendDialogue<T>(code:string,body:any,onDraft:(r:DraftReply[])=>void,onStatus:(text:string)=>void=()=>{},api:Api=brigadeApi):Promise<T>{
 let acknowledged=false,definitelyUnsent=false
 try{return await withRequestDeadline(async signal=>{
  let wake=()=>{},draftSize=0,posting=true
  const disconnected=new Promise<void>(resolve=>wake=resolve)
  const progress=(replies:DraftReply[])=>{if(signal.aborted)return;acknowledged=true;const size=replies.reduce((n,r)=>n+r.text.length,0);if(size>=draftSize){draftSize=size;onDraft(replies)}}
  const post=api(code,body,105000,progress,signal).catch(error=>{
   signal.throwIfAborted()
   // Validation/auth failures are final. Only an accepted or ambiguously sent
   // request needs recovery; never create another paid model request.
   if(error.accepted===false||error.sent===false||(!error.saved&&[400,401,403,413,422,429].includes(error.status))){definitelyUnsent=true;throw error}
   if(error.saved)acknowledged=true
   posting=false;wake();onStatus('Проверяем сохранённый ответ…')
   return new Promise<never>((_,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener('abort',()=>reject(signal.reason),{once:true})})
  })
  const receipt=(async()=>{
   // Check independently of EOF. This also handles a missing terminal packet
   // while the transport continues sending heartbeat packets indefinitely.
   await Promise.race([pause(6000,signal),disconnected]);signal.throwIfAborted()
   try{return await recoverDialogue<T>(dialogueThread(code,body),body.archive.requestId,progress,text=>{acknowledged=true;if(!signal.aborted)onStatus(text)},api,signal)}
   catch(error){
    // A failed read endpoint must not discard a healthy POST's completed reply.
    if(posting&&!(error as any).saved)return post
    throw error
   }
  })()
  return await Promise.race([post,receipt])
 },120000)}catch(error){
  throw Object.assign(error instanceof Error?error:new Error(String(error)),acknowledged?{saved:true}:!definitelyUnsent?{uncertain:true}:{})
 }
}
