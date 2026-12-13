import {admissionHeaders} from '../admission'
import {consumeDialogue,type DraftReply} from '../dialogueStream'
import {withRequestDeadline} from '../requestDeadline'
import {fetchApiResponse,readApiJson} from '../apiRequest'
import { auth } from '../../firebase/config'
import type { BrigadeConfig, BrigadeState, BrigadeSeat, BrigadeCommand } from './model'
import {networkResponse,networkRequestStarted,networkUpload,networkFailure} from '../networkDiagnostics'
export interface BrigadeMember extends BrigadeSeat { nickname:string; seen:number }
export interface BrigadeRoom {
 code:string; config:BrigadeConfig; status:'waiting'|'playing'|'finished'; host:boolean; me:BrigadeSeat|null;
 members:BrigadeMember[]; version:number;ack:number;updatedAt:number;now:number;snapshot:BrigadeState|null;
 ownSide?:BrigadeSeat['side']|null;controlledSeats?:Array<BrigadeSeat&{seen:number}>;
 configKey?:string
 commands:Array<{id:number;requestId?:string;side:BrigadeSeat['side'];sector:number;command:BrigadeCommand}>
}
export async function brigadeApi<T>(path:string,body?:unknown,timeout=12000,onDraft?:(replies:DraftReply[])=>void,signal?:AbortSignal):Promise<T> {
 let sent=false
 try{return await withRequestDeadline(async deadline=>{
  const user=auth.currentUser;if(!user)throw Object.assign(new Error('Войдите в аккаунт'),{status:401})
  const token=await user.getIdToken();deadline.throwIfAborted()
  if(auth.currentUser?.uid!==user.uid)throw Object.assign(new Error('Аккаунт изменился. Откройте чат заново.'),{status:401})
  sent=true
  const started=performance.now(),finish=networkRequestStarted()
  const serialized=body===undefined?undefined:JSON.stringify(onDraft?{...(body as Record<string,unknown>),stream:true}:body)
  if(serialized)networkUpload(new TextEncoder().encode(serialized).length)
  try{
  const response=await fetchApiResponse(`/api/brigade/${path}`,{method:body===undefined?'GET':'POST',headers:{...admissionHeaders(),Authorization:`Bearer ${token}`,'Content-Type':'application/json','X-Combat-Terrain-Rules':'2','X-Combat-Reserve-Intake':'1','X-Combat-Artillery-Mobility':'1','X-Combat-Tactical-Rules':'1','X-Combat-Defense-Rules':'2','X-Combat-Brigade-Forces':'1','X-Combat-Brigade-Speed':'2'},body:serialized,signal:deadline})
  if(response.ok&&response.headers.get('content-type')?.includes('application/x-ndjson'))return consumeDialogue<T>(response,onDraft??(()=>{}))
  const result=await readApiJson<T>(response)
  if(/^B[A-HJ-NP-Z2-9]{5}(?:[/?]|$)/.test(path))networkResponse(new TextEncoder().encode(JSON.stringify(result)).length,performance.now()-started,response.headers.get('server-timing'))
  return result
  }finally{finish()}
 },timeout,signal)}catch(error){if(sent&&!(signal?.aborted))networkFailure();throw Object.assign(error instanceof Error?error:new Error(String(error)),{sent})}
}
