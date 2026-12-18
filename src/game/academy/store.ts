import {auth} from '../../firebase/config'
import {brigadeApi} from '../brigade/network'
import type {AcademyState,AcademyOperational,Institution,StoredInstitution,CommanderId} from './domain'
import type {TrainingDifficulty} from '../../core/training'
export interface AcademyResponse {aiSchool?:import('../../../shared/ai-school.mjs').PublicSchool|null;state:AcademyState;operational:AcademyOperational;rulesVersion:string;tacticalPending?:Array<{commander:string;mode:import('../tactics/domain').TacticalMode;count:number}>}
const key=(uid=auth.currentUser?.uid)=>`combat-academy:${uid??'local'}`
export function cachedAcademy():AcademyOperational|undefined{try{return JSON.parse(localStorage.getItem(key())??'null')??undefined}catch{return undefined}}
function sameOwner<T>(result:T,uid:string|undefined):T{if(!uid||auth.currentUser?.uid!==uid)throw Object.assign(new Error('Аккаунт изменился. Откройте Академию заново.'),{status:401});return result}
function cache<T extends {operational:AcademyOperational}>(result:T,uid:string|undefined):T{sameOwner(result,uid);try{localStorage.setItem(key(uid),JSON.stringify(result.operational))}catch{/* Server copy remains authoritative. */}return result}
const academyReads=new Map<string,{uid:string|undefined;promise:Promise<AcademyResponse>}>()
export function loadAcademy(options:{observe?:boolean}={}):Promise<AcademyResponse>{
 const uid=auth.currentUser?.uid,path=options.observe?'academy?observe=1':'academy',existing=academyReads.get(path)
 if(existing&&existing.uid===uid)return existing.promise
 const request={uid,promise:undefined! as Promise<AcademyResponse>}
 request.promise=brigadeApi<AcademyResponse>(path).then(result=>cache(result,uid)).finally(()=>{if(academyReads.get(path)===request)academyReads.delete(path)})
 academyReads.set(path,request);return request.promise
}
export async function loadAcademyWorkStatus():Promise<{hasWork:boolean}>{const uid=auth.currentUser?.uid;return sameOwner(await brigadeApi<{hasWork:boolean}>('academy?workStatus=1'),uid)}
/** Explicit bounded continuation of work already requested by the player.
 * Reading a conversation remains a pure GET and never implies new consent. */
let workRequest:{uid:string|undefined;promise:Promise<AcademyResponse>}|undefined
export function continueAcademyWork():Promise<AcademyResponse>{
 const uid=auth.currentUser?.uid
 if(workRequest&&workRequest.uid===uid)return workRequest.promise
 const request={uid,promise:undefined! as Promise<AcademyResponse>}
 request.promise=brigadeApi<AcademyResponse>('academy',{institution:'academy',action:'work'},15000)
  .then(result=>cache(result,uid)).finally(()=>{if(workRequest===request)workRequest=undefined})
 workRequest=request
 return request.promise
}
let battleRequest:{uid:string|undefined;promise:Promise<AcademyOperational|undefined>}|undefined
/** New battles need the current assigned profiles, not all historical trials.
 * Share concurrent preparation reads, but never reuse a completed request for
 * the next match: a newly assigned tactic must be picked up at its start. */
export function battleAcademy():Promise<AcademyOperational|undefined>{
 const uid=auth.currentUser?.uid
 if(battleRequest&&battleRequest.uid===uid)return battleRequest.promise
 const request={uid,promise:undefined! as Promise<AcademyOperational|undefined>}
 request.promise=brigadeApi<{operational:AcademyOperational;rulesVersion:string}>('academy?operational=1')
  .then(result=>cache(result,uid).operational).catch(()=>auth.currentUser?.uid===uid?cachedAcademy():undefined)
  .finally(()=>{if(battleRequest===request)battleRequest=undefined})
 battleRequest=request;return request.promise
}
export async function academyAction(institution:Institution,action:string,details:{archiveBattle?:import('./archive').AcademyBattleRef;sessionId?:string;lessonEdit?:{title?:string;purpose?:string;instructions?:string};settings?:import('./preferences').InstitutionSettingsChange['settings'];scope?:'current'|'all';commander?:CommanderId;difficulty?:TrainingDifficulty;text?:string;replyToId?:string;kind?:string;lessonId?:string;enabled?:boolean;reportId?:string;reportSource?:'reports'|'enemy-reports'}={},requestId:string=crypto.randomUUID()):Promise<AcademyResponse>{const uid=auth.currentUser?.uid;return cache(await brigadeApi<AcademyResponse>('academy',{institution,action,...details,requestId},action==='chat'?100000:12000),uid)}
export interface AcademyHistory {entries:Array<{cursor:string;kind:string;id:string;at:number;payload:Record<string,unknown>}>;next:string|null}
export async function loadAcademyHistory(kind:StoredInstitution|'action'|'job',before?:string):Promise<AcademyHistory>{const uid=auth.currentUser?.uid;return sameOwner(await brigadeApi<AcademyHistory>(`academy?history=${kind}${before?`&before=${encodeURIComponent(before)}`:''}&limit=30`),uid)}

export async function loadAcademyVisual(ref:string,offset=0):Promise<{chunks:Array<{index:number;frames:import('./visual-trace').VisualFrame[];orders:import('./visual-trace').VisualOrder[]}>}>{const uid=auth.currentUser?.uid;return sameOwner(await brigadeApi(`academy?visual=${encodeURIComponent(ref)}&offset=${offset}`),uid)}

export async function loadInstitutionMessage(institution:StoredInstitution,id:string):Promise<import('./domain').InstitutionMessage>{const uid=auth.currentUser?.uid;return sameOwner(await brigadeApi(`academy?observe=1&institution=${institution}&message=${encodeURIComponent(id)}`),uid)}

export async function listAcademyArchive(before?:string){
 const uid=auth.currentUser?.uid,params=new URLSearchParams({battleArchive:'1'})
 if(before)params.set('before',before)
 return sameOwner(await brigadeApi<import('./archive').AcademyArchivePage>('academy?'+params),uid)
}
