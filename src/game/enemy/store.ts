import {operationalMemory} from '../../core/commander-memory'
import {syncCommanderExperience,finishExperienceWrites} from './experience-sync'
import {auth} from '../../firebase/config'
import {brigadeApi} from '../brigade/network'
import {defaultEnemyProfile,type EnemyProfile} from '../../core/enemy-ai'
import {battleAcademy} from '../academy/store'
const key=(owner=auth.currentUser?.uid)=>`combat-enemy-profile:${owner??'local'}`
function checkOwner(owner:string|undefined):void{if(auth.currentUser?.uid!==owner)throw Object.assign(new Error('Аккаунт изменился. Откройте настройки заново.'),{status:401})}
export function rememberEnemy(profile:EnemyProfile,owner=auth.currentUser?.uid):void{checkOwner(owner);try{localStorage.setItem(key(owner),JSON.stringify(profile))}catch{}}
export async function loadEnemyProfile(options:{backgroundSync?:boolean}={}):Promise<{profile:EnemyProfile;version:number;available:boolean;memory?:EnemyProfile['memory']}>{
 const owner=auth.currentUser?.uid
 if(options.backgroundSync!==false)void syncCommanderExperience().catch(()=>{/* Local archives retry on next visit. */})
 const result=await brigadeApi<{profile:EnemyProfile;version:number;available:boolean;memory?:EnemyProfile['memory']}>('enemy');checkOwner(owner);result.profile.memory=result.memory;rememberEnemy(result.profile,owner);return result
}
export async function trainingEnemyProfile():Promise<EnemyProfile>{
 const owner=auth.currentUser?.uid
 try { return (await loadEnemyProfile({backgroundSync:false})).profile }
 catch {
  checkOwner(owner)
  try { const cached=JSON.parse(localStorage.getItem(key(owner))??'null');if(cached?.revision===1)return cached }catch{}
  return defaultEnemyProfile()
 }
}
export async function battleEnemyProfile():Promise<EnemyProfile>{
 const owner=auth.currentUser?.uid,academyRequest=battleAcademy()
 await finishExperienceWrites()
 checkOwner(owner)
 const [academy,result]=await Promise.all([academyRequest,loadEnemyProfile({backgroundSync:false}).catch(()=>null)])
 checkOwner(owner)
 if(result){const profile=result.profile;return {...profile,academy,memory:{battalion:operationalMemory(profile.memory?.battalion),brigade:operationalMemory(profile.memory?.brigade)}}}
 try{const cached=JSON.parse(localStorage.getItem(key(owner))??'null');if(cached?.revision===1)return {...cached,academy}}catch{}
 return {...defaultEnemyProfile(),academy}
}
export async function saveEnemyProfile(profile:EnemyProfile,version:number):Promise<number>{const owner=auth.currentUser?.uid,result=await brigadeApi<{version:number}>('enemy',{profile:{revision:profile.revision,levels:profile.levels},version});checkOwner(owner);rememberEnemy(profile,owner);return result.version}
