import {get,push,ref,serverTimestamp,set,update} from 'firebase/database'
import {db} from './config'
import {createCapabilityCache} from './capabilityCache'
import {networkFailure} from '../game/networkDiagnostics'
import {journalEntryKey,BATTLE_LOG_REVISION,type JournalEntry} from '../game/battleJournal'
import type {GameMove} from '@core/types'

// Enabled only by the matching additive Firebase rules release.
const capability=createCapabilityCache(()=>get(ref(db,'_capabilities/battleJournalV1')))
export const battleJournalReady=capability.ready

/** Host-side writer of the application schedule. Writes are queued by the SDK in
 * order; a failure is a diagnostic only and never a message over the battlefield. */
export class HostJournalWriter{
 private index=0
 private constructor(readonly code:string,readonly epoch:string){}
 static open(code:string,header:{t:number;b:number;r:number;x:boolean;k:boolean;a:boolean}):HostJournalWriter{
  const epoch=push(ref(db,`rooms/${code}/journal`)).key
  if(!epoch)throw Error('journal epoch')
  const writer=new HostJournalWriter(code,epoch)
  writer.track(set(ref(db,`rooms/${code}/journal/${epoch}/h`),{v:BATTLE_LOG_REVISION,t:header.t,b:header.b,r:header.r,x:header.x?1:0,k:header.k?1:0,a:header.a?1:0,at:serverTimestamp()}))
  return writer
 }
 private track(write:Promise<unknown>):void{void write.catch(error=>{networkFailure();console.warn('[battle-journal] write deferred',error)})}
 private entry(move:string,tick:number):[string,JournalEntry]{return [`journal/${this.epoch}/e/${journalEntryKey(this.index++)}`,{m:move,t:tick}]}
 /** The host's own order and its schedule entry are one atomic update. */
 hostOrder(move:Omit<GameMove,'id'>,tick:number):string{
  const key=push(ref(db,`rooms/${this.code}/moves`)).key!
  const [path,value]=this.entry(key,tick)
  this.track(update(ref(db,`rooms/${this.code}`),{[`moves/${key}`]:move,[path]:value}))
  return key
 }
 guestOrder(moveKey:string,tick:number):void{const [path,value]=this.entry(moveKey,tick);this.track(set(ref(db,`rooms/${this.code}/${path}`),value))}
 final(tick:number,hash:string):Promise<void>{return set(ref(db,`rooms/${this.code}/journal/${this.epoch}/f`),{t:tick,h:hash}).catch(error=>{networkFailure();console.warn('[battle-journal] final hash deferred',error)})}
}
