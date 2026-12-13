import {operationalMemory} from '../../core/commander-memory'
import {syncCommanderExperience} from '../enemy/experience-sync'
import { brigadeApi } from './network'
import { auth } from '../../firebase/config'
import { emptyBriefing, type BriefingProfile } from './briefing'
import {battleAcademy} from '../academy/store'
const key=(owner=auth.currentUser?.uid)=>`brigade-confirmed-briefing:${owner??'local'}`
function checkOwner(owner:string|undefined):void{if(auth.currentUser?.uid!==owner)throw Object.assign(new Error('Аккаунт изменился. Откройте настройки заново.'),{status:401})}
function remember(profile:BriefingProfile,owner:string|undefined):void{checkOwner(owner);try{localStorage.setItem(key(owner),JSON.stringify(profile))}catch{/* Cloud record remains authoritative. */}}
export async function loadBriefing(options:{backgroundSync?:boolean}={}):Promise<{profile:BriefingProfile;version:number}>{
 const owner=auth.currentUser?.uid
 if(options.backgroundSync!==false)void syncCommanderExperience().catch(()=>{/* Local archives retry on next visit. */})
 const result=await brigadeApi<{profile:BriefingProfile|null;version:number;memory?:BriefingProfile['memory']}>('briefing');checkOwner(owner)
 const profile=result.profile??emptyBriefing();profile.chats={};profile.memory=result.memory;remember(profile,owner)
 return {profile,version:result.version}
}
export async function battleBriefing():Promise<BriefingProfile>{
 const owner=auth.currentUser?.uid
 const [academy,result]=await Promise.all([battleAcademy(),loadBriefing({backgroundSync:false}).catch(()=>null)])
 checkOwner(owner)
 if(result){const profile=result.profile;return {...profile,academy,memory:operationalMemory(profile.memory)}}else{
  try{const cached=JSON.parse(localStorage.getItem(key(owner))??'null') as BriefingProfile|null;if(cached?.revision===1)return {...cached,academy,memory:operationalMemory(cached.memory)}}catch{/* No confirmed offline replica. */}
  return {...emptyBriefing(),academy}
 }
}
export async function saveBriefing(profile:BriefingProfile,version:number):Promise<number>{const owner=auth.currentUser?.uid,result=await brigadeApi<{version:number}>('briefing',{profile:{...profile,memory:undefined,chats:{}},version});checkOwner(owner);remember(profile,owner);return result.version}
