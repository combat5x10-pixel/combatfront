import {activateModalFocus} from '../ui/modalFocus'
import {auth} from '../firebase/config'
import {fetchApiResponse,readApiJson} from './apiRequest'
import {withRequestDeadline} from './requestDeadline'
import {admissionWaitCoordinator} from './admissionWait'

type Admission={enabled:boolean;admitted:boolean;position:number;leaseMs:number;retryAfterMs:number}
type AdmissionSession={id:string;user:NonNullable<typeof auth.currentUser>;validUntil:number;heartbeat?:ReturnType<typeof setInterval>}
// Memory identity deliberately differs between tabs, including duplicated tabs.
let activeSession:AdmissionSession|undefined
let cachedConfig:{enabled:boolean;until:number}|undefined
const coordinatedWait=admissionWaitCoordinator(wait)
export function admissionHeaders():Record<string,string>{return activeSession&&activeSession.user.uid===auth.currentUser?.uid?{'x-combat-session':activeSession.id}:{}}
async function request(session:AdmissionSession,action:'claim'|'heartbeat'|'release',signal?:AbortSignal):Promise<Admission>{
 return withRequestDeadline(async deadline=>{
  const token=await session.user.getIdToken();deadline.throwIfAborted()
  if(auth.currentUser?.uid!==session.user.uid)throw Error('Аккаунт изменился. Откройте онлайн-бои заново.')
  const result=await readApiJson<Admission>(await fetchApiResponse('/api/admission',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({action,sessionId:session.id}),signal:deadline,cache:'no-store'}))
  deadline.throwIfAborted()
  return result
 },12000,signal)
}
function releaseSession(session:AdmissionSession){
 clearInterval(session.heartbeat);session.heartbeat=undefined;session.validUntil=0
 if(activeSession===session)activeSession=undefined
 if(session.user.uid===auth.currentUser?.uid)void request(session,'release').catch(()=>{})
}
function remember(session:AdmissionSession,result:Admission){
 if(activeSession!==session||session.user.uid!==auth.currentUser?.uid)return
 session.validUntil=result.admitted?Date.now()+result.leaseMs:0
 if(result.enabled&&result.admitted&&!session.heartbeat)session.heartbeat=setInterval(()=>{
  if(activeSession!==session||session.user.uid!==auth.currentUser?.uid){releaseSession(session);return}
  // Temporary admission failure must never interrupt an existing fight.
  void request(session,'heartbeat').then(next=>{if(activeSession===session)session.validUntil=next.admitted?Date.now()+next.leaseMs:0}).catch(()=>{})
 },45000)
}
export function releaseOnlineAdmission():void{
 coordinatedWait.cancel()
 if(activeSession)releaseSession(activeSession)
}
/** Called only when the player opens online rooms or creates/joins a new fight. */
export function waitForOnlineAdmission(signal?:AbortSignal):Promise<boolean>{
 if(signal?.aborted)return Promise.resolve(false)
 if(activeSession&&activeSession.user.uid!==auth.currentUser?.uid)releaseOnlineAdmission()
 if(activeSession&&activeSession.validUntil>Date.now()+5000)return Promise.resolve(true)
 return coordinatedWait(signal,auth.currentUser?.uid??'')
}
async function wait(signal:AbortSignal):Promise<boolean>{
 const owner=auth.currentUser?.uid
 const controller=new AbortController(),cancel=()=>controller.abort()
 if(signal.aborted)return false
 signal.addEventListener('abort',cancel,{once:true})
 let session:AdmissionSession|undefined,admitted=false
 let panel:HTMLDivElement|undefined,timer:ReturnType<typeof setTimeout>|undefined,releaseFocus:(()=>void)|undefined
 try{
  let config:{enabled:boolean}|undefined=cachedConfig&&cachedConfig.until>Date.now()?cachedConfig:undefined
  while(!controller.signal.aborted){
   let result:Admission|undefined,error:unknown
   try{
    if(auth.currentUser?.uid!==owner)return false
    if(!config){
     const received=await withRequestDeadline(async deadline=>readApiJson<{enabled:boolean}>(await fetchApiResponse('/api/admission',{cache:'no-store',signal:deadline})),12000,controller.signal)
     controller.signal.throwIfAborted()
     if(auth.currentUser?.uid!==owner)return false
     if(typeof received?.enabled!=='boolean')throw Error('Не удалось проверить свободные места. Повторите попытку.')
     config={enabled:received.enabled}
     cachedConfig={enabled:config.enabled,until:Date.now()+60000}
    }
    controller.signal.throwIfAborted()
    if(auth.currentUser?.uid!==owner)return false
    if(!config.enabled){admitted=true;return true}
    if(!session){
     const user=auth.currentUser;if(!user)throw Error('Войдите в игру.')
     session=activeSession??{id:crypto.randomUUID(),user,validUntil:0};activeSession=session
    }
    result=await request(session,'claim',controller.signal)
    controller.signal.throwIfAborted()
    if(activeSession!==session||session.user.uid!==auth.currentUser?.uid)return false
    remember(session,result);if(result.admitted){admitted=true;return true}
   }catch(err){error=err}
   if(controller.signal.aborted)return false
   if(!panel){
    panel=document.createElement('div');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label','Ожидание свободного места')
    panel.style.cssText='position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.92);display:flex;flex-direction:column;justify-content:center;align-items:center;gap:20px;padding:24px;color:white;text-align:center;font:18px system-ui'
    const text=document.createElement('p');text.dataset.admissionStatus='';text.setAttribute('role','status');panel.append(text)
    const retry=document.createElement('button');retry.type='button';retry.dataset.admissionRetry='';retry.textContent='Повторить';retry.style.cssText='font:inherit;padding:12px 24px';panel.append(retry)
    const close=document.createElement('button');close.type='button';close.textContent='Вернуться в лобби';close.style.cssText='font:inherit;padding:12px 24px';close.onclick=cancel;panel.append(close)
    document.body.append(panel);releaseFocus=activateModalFocus(panel,{label:'Ожидание свободного места',onClose:cancel,signal:controller.signal});close.focus()
   }
   const text=panel.querySelector<HTMLElement>('[data-admission-status]')!,retry=panel.querySelector<HTMLButtonElement>('[data-admission-retry]')!
   text.textContent=error?(error instanceof Error?error.message:'Не удалось проверить свободные места. Повторите попытку.'):`Все места заняты. Ваше место в очереди: ${result!.position}. Подключим автоматически, когда место освободится.`
   retry.hidden=!error
   await new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);controller.signal.removeEventListener('abort',done);retry.onclick=null;resolve()};controller.signal.addEventListener('abort',done,{once:true});retry.onclick=done;if(!error)timer=setTimeout(done,Math.max(3000,result!.retryAfterMs))})
  }
  return false
 }catch(error){if(controller.signal.aborted)return false;throw error}
 finally{clearTimeout(timer);releaseFocus?.();panel?.remove();signal.removeEventListener('abort',cancel);if(!admitted&&session)releaseSession(session)}
}
