import {auth} from '../../firebase/config'
import {brigadeApi} from '../brigade/network'
import {applyAcademyPlayerAction,playerGameState,stepAcademyPlayer,type AcademyPlayerGame,type AcademyPlayerCommand,type AcademyPlayerResult} from './player-runtime'
import type {PlayerAction} from '../../core/types'
export async function startAcademyPlayer(mode:'lesson'|'championship',kind?:string,opponent?:string):Promise<AcademyPlayerGame>{
 const uid=auth.currentUser?.uid
 const response=await brigadeApi<{game:AcademyPlayerGame}>('academy',{institution:'academy',action:'player-start',mode,kind,opponent},15000)
 if(!uid||uid!==auth.currentUser?.uid)throw Error('Аккаунт изменился')
 return response.game
}
export async function abandonAcademyLesson(id:string){return brigadeApi('academy',{institution:'academy',action:'player-abandon',id})}
/** Unconfirmed ticks beyond one regular 5 s sync interval start catch-up. */
const CATCH_UP_TICKS=100
export class AcademyPlayerClient {
 pending:AcademyPlayerCommand[]=[];confirmedTick=0;confirmedSeq=0;error='';result?:AcademyPlayerResult
 private inflight:Promise<void>|null=null;private lastSave=-1;private nextSyncAt=0;private syncFailures=0
 constructor(public run:AcademyPlayerGame,readonly uid:string){
  this.confirmedTick=playerGameState(run).tick;this.confirmedSeq=run.ackSeq
  const original=structuredClone(run)
  try{const saved=JSON.parse(localStorage.getItem(this.key)??'null')
   if(saved&&Number.isSafeInteger(saved.tick)&&saved.tick>=this.confirmedTick&&saved.tick-this.confirmedTick<=1200&&Array.isArray(saved.commands)){
    const commands=saved.commands.filter((c:AcademyPlayerCommand)=>c.seq>run.ackSeq) as AcademyPlayerCommand[]
    let index=0
    while(run.status==='active'&&this.game.tick<=saved.tick){
     while(commands[index]?.tick===this.game.tick){const c=commands[index++];if(c.seq!==this.confirmedSeq+this.pending.length+1||!applyAcademyPlayerAction(run,c.action))throw Error('Не удалось восстановить приказ');this.pending.push(c)}
     if(this.game.tick===saved.tick)break;stepAcademyPlayer(run)
    }
   }
  }catch{this.run=original;this.pending=[];this.error='Локальное продолжение недоступно. Восстановлен подтверждённый сервером ход.'}
 }
 get key(){return `combat-academy-player:${this.uid}:${this.run.id}`}
 get game(){return playerGameState(this.run)}
 issue(action:PlayerAction){if(this.uid!==auth.currentUser?.uid||!applyAcademyPlayerAction(this.run,action))return false;this.pending.push({seq:this.confirmedSeq+this.pending.length+1,tick:this.game.tick,action:structuredClone(action)});this.persist();return true}
 step(){
  if(this.game.tick-this.confirmedTick>=600){
   this.error||='Ожидаем сохранения хода. Бой на паузе.'
   this.autoSync();return
  }
  stepAcademyPlayer(this.run)
  if(this.game.tick-this.lastSave>=20)this.persist()
  this.autoSync()
 }
 private autoSync(){if(!this.inflight&&Date.now()>=this.nextSyncAt)void this.sync().catch(()=>{})}
 persist(){try{localStorage.setItem(this.key,JSON.stringify({tick:this.game.tick,commands:this.pending}));this.lastSave=this.game.tick}catch{this.error='Не удалось сохранить ход в браузере. Сохраняем на сервер.'}}
 sync():Promise<void>{
  if(this.inflight)return this.inflight
  this.nextSyncAt=Date.now()+5000
  if(this.uid!==auth.currentUser?.uid){this.error='Аккаунт изменился';return Promise.reject(Error(this.error))}
  this.persist();const tick=this.pending[256]?.tick??this.game.tick,commands=structuredClone(this.pending.slice(0,256))
  this.inflight=brigadeApi<{tick:number;ackSeq:number;status:string;result?:AcademyPlayerResult}>('academy',{institution:'academy',action:'player-step',id:this.run.id,tick,commands},15000).then(r=>{
   if(this.uid!==auth.currentUser?.uid)throw Error('Аккаунт изменился')
   this.confirmedTick=r.tick;this.confirmedSeq=r.ackSeq;this.pending=this.pending.filter(c=>c.seq>r.ackSeq);this.error='';this.result=r.result;this.syncFailures=0
   // The server verifies a bounded slice per request. While it is still more
   // than one regular interval behind, ask again immediately: the backlog
   // drains in bounded requests and the 30 s pause is not reached.
   this.nextSyncAt=Date.now()+(r.status==='active'&&(this.game.tick-r.tick>CATCH_UP_TICKS||this.pending.length>256)?0:5000);this.persist()
  }).catch(e=>{this.error=(e as Error).message;this.nextSyncAt=Date.now()+Math.min(10000,5000*2**Math.min(this.syncFailures++,3));throw e}).finally(()=>{this.inflight=null})
  return this.inflight
 }
 async flush(){for(let i=0;i<12;i++){await this.sync();if(this.confirmedTick>=this.game.tick&&!this.pending.length)return}throw Error('Сервер продолжает проверку хода. Повторите сохранение.')}
}
