import {get,ref} from 'firebase/database'
import {db} from './config'

// Read-only capability is enabled by the additive result-schema migration.
// Without it an online battle keeps its previous rules, rather than producing
// an unwritable result and retrying the same rejected transaction every frame.
let cached:{until:number;value:Promise<boolean>}|undefined
export function firebaseExhaustionDrawReady():Promise<boolean>{
 if(cached&&cached.until>Date.now())return cached.value
 const value=new Promise<boolean>(resolve=>{
  const timer=setTimeout(()=>resolve(false),1500)
  get(ref(db,'_capabilities/exhaustionDrawV1')).then(
   ()=>{clearTimeout(timer);resolve(true)},()=>{clearTimeout(timer);resolve(false)})
 })
 cached={until:Date.now()+60000,value};return value
}
