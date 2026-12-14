import {get,ref} from 'firebase/database'
import {db} from './config'

// The empty, read-only path is enabled by the same rules release as terrain
// configs/checkpoints/replays. Never send the new schema to the old backend.
let cached:{until:number;value:Promise<boolean>}|undefined
let cachedV2:{until:number;value:Promise<boolean>}|undefined
/** Separate capability; V1 readiness must never imply V2 checkpoint support. */
export function firebaseTerrainV2Ready():Promise<boolean>{
 if(cachedV2&&cachedV2.until>Date.now())return cachedV2.value
 const value=new Promise<boolean>(resolve=>{
  const timer=setTimeout(()=>resolve(false),4000)
  get(ref(db,'_capabilities/terrainRulesV2')).then(()=>{clearTimeout(timer);resolve(true)},()=>{clearTimeout(timer);resolve(false)})
 })
 cachedV2={until:Date.now()+60000,value}
 return value
}
export function firebaseTerrainReady():Promise<boolean>{
 if(cached&&cached.until>Date.now())return cached.value
 const value=new Promise<boolean>(resolve=>{
  const timer=setTimeout(()=>resolve(false),4000)
  get(ref(db,'_capabilities/terrainRulesV1')).then(()=>{clearTimeout(timer);resolve(true)},()=>{clearTimeout(timer);resolve(false)})
 })
 cached={until:Date.now()+60000,value}
 return value
}

let cachedField:{until:number;value:Promise<boolean>}|undefined
/** Online field rule modes (config/state fieldRules, state fieldWorks) need their
 * own rules release: `scripts/build-firebase-field-rules.mjs`. Until the
 * capability is readable, online rooms stay classic. */
export function firebaseFieldRulesReady():Promise<boolean>{
 if(cachedField&&cachedField.until>Date.now())return cachedField.value
 const value=new Promise<boolean>(resolve=>{
  const timer=setTimeout(()=>resolve(false),4000)
  get(ref(db,'_capabilities/fieldRulesV1')).then(()=>{clearTimeout(timer);resolve(true)},()=>{clearTimeout(timer);resolve(false)})
 })
 cachedField={until:Date.now()+60000,value}
 return value
}
