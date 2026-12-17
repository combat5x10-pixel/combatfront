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
/** The server's confirmed run (read-only; never creates a match). */
export async function resumeAcademyPlayer(id:string):Promise<AcademyPlayerGame>{
 return (await brigadeApi<{game:AcademyPlayerGame}>('academy',{institution:'academy',action:'player-resume',id},15000)).game
}
/** Re-apply unconfirmed orders onto a confirmed run, stepping to each order's
 * tick. Stops at the first order the engine no longer accepts. */
export function replayPlayerCommands(run:AcademyPlayerGame,commands:AcademyPlayerCommand[]):AcademyPlayerCommand[]{
 const game=playerGameState(run),kept:AcademyPlayerCommand[]=[]
 for(const c of commands){
  if(run.status!=='active'||c.tick<game.tick||c.tick-game.tick>1200||c.seq!==run.ackSeq+kept.length+1)break
  while(run.status==='active'&&game.tick<c.tick)stepAcademyPlayer(run)
  if(run.status!=='active'||!applyAcademyPlayerAction(run,c.action))break
  kept.push(c)
 }
 return kept
}
const status=(error:unknown)=>Number((error as {status?:number})?.status)
/** Unconfirmed ticks beyond one regular 5 s sync interval start catch-up. */
const CATCH_UP_TICKS=100
export class AcademyPlayerClient {
 pending:AcademyPlayerCommand[]=[];confirmedTick=0;confirmedSeq=0;error='';result?:AcademyPlayerResult
 /** Set when this match cannot continue in this session. The server keeps the
  * last confirmed tick; the scene shows the reason and lets the player leave. */
 fatal=''
 private inflight:Promise<void>|null=null;private lastSave=-1;private nextSyncAt=0;private syncFailures=0
 private resyncing:Promise<void>|null=null;private rejections=0;private resyncedWhileFailing=false
 constructor(public run:AcademyPlayerGame,readonly uid:string,private readonly load:(id:string)=>Promise<AcademyPlayerGame>=resumeAcademyPlayer){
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
 /** Play is held for the server (pause, failed confirmations or reload). */
 get waiting(){return !this.fatal&&this.run.status==='active'&&(this.game.tick-this.confirmedTick>=600||this.syncFailures>0||!!this.resyncing)}
 step(){
  if(this.fatal||this.resyncing)return
  if(this.game.tick-this.confirmedTick>=600){
   this.error||='Ожидаем сохранения хода. Бой на паузе.'
   this.autoSync();return
  }
  stepAcademyPlayer(this.run)
  if(this.game.tick-this.lastSave>=20)this.persist()
  this.autoSync()
 }
 private autoSync(){if(!this.inflight&&!this.resyncing&&!this.fatal&&Date.now()>=this.nextSyncAt)void this.sync().catch(()=>{})}
 persist(){try{localStorage.setItem(this.key,JSON.stringify({tick:this.game.tick,commands:this.pending}));this.lastSave=this.game.tick}catch{this.error='Не удалось сохранить ход в браузере. Сохраняем на сервер.'}}
 sync():Promise<void>{
  if(this.inflight)return this.inflight
  if(this.fatal)return Promise.reject(Error(this.fatal))
  this.nextSyncAt=Date.now()+5000
  if(this.uid!==auth.currentUser?.uid){this.error='Аккаунт изменился';return Promise.reject(Error(this.error))}
  this.persist();const tick=this.pending[256]?.tick??this.game.tick,commands=structuredClone(this.pending.slice(0,256))
  this.inflight=brigadeApi<{tick:number;ackSeq:number;status:string;result?:AcademyPlayerResult}>('academy',{institution:'academy',action:'player-step',id:this.run.id,tick,commands},15000).then(r=>{
   if(this.uid!==auth.currentUser?.uid)throw Error('Аккаунт изменился')
   this.confirmedTick=r.tick;this.confirmedSeq=r.ackSeq;this.pending=this.pending.filter(c=>c.seq>r.ackSeq);this.error='';this.result=r.result;this.syncFailures=0;this.rejections=0;this.resyncedWhileFailing=false
   // The server verifies a bounded slice per request. While it is still more
   // than one regular interval behind, ask again immediately: the backlog
   // drains in bounded requests and the 30 s pause is not reached.
   this.nextSyncAt=Date.now()+(r.status==='active'&&(this.game.tick-r.tick>CATCH_UP_TICKS||this.pending.length>256)?0:5000);this.persist()
  }).catch(e=>{
   this.error=(e as Error).message;this.nextSyncAt=Date.now()+Math.min(10000,5000*2**Math.min(this.syncFailures++,3))
   this.recover(e)
   throw e
  }).finally(()=>{this.inflight=null})
  return this.inflight
 }
 /** No failure path waits forever. A rejected slice (400/404) reloads the
  * confirmed run and replays the still-valid orders, then without them; a
  * third rejection, or two minutes of failures with the server reachable,
  * stops this session with the reason. Repeated other errors also reload. */
 private recover(error:unknown){
  if(this.run.status!=='active')return
  const code=status(error)
  if(code===400||code===404){
   this.rejections++
   if(this.rejections>=3){this.fatal=`Матч нельзя продолжить: ${(error as Error).message}. Сохранён последний подтверждённый ход.`;return}
   void this.resync(this.rejections>=2||!this.pending.length).catch(()=>{})
  }else if(this.syncFailures>=12&&this.resyncedWhileFailing){
   this.fatal='Сервер не подтверждает ход. Матч сохранён на последнем подтверждённом ходе; продолжите его позже.'
  }else if(this.syncFailures>=4&&this.syncFailures%4===0)void this.resync(false).catch(()=>{})
 }
 /** Replace local play with the server's confirmed run. */
 resync(dropPending=false):Promise<void>{
  if(this.resyncing)return this.resyncing
  this.resyncing=(async()=>{
   let fresh:AcademyPlayerGame
   try{fresh=await this.load(this.run.id)}catch(e){if(status(e)===404)this.fatal='Матч не найден на сервере. Вернитесь в Академию.';throw e}
   if(this.uid!==auth.currentUser?.uid)throw Error('Аккаунт изменился')
   if(!fresh||fresh.id!==this.run.id){this.fatal='Сервер вернул другой матч. Вернитесь в Академию.';return}
   this.resyncedWhileFailing=this.syncFailures>0
   if(fresh.status!=='active'||!fresh.runtime){
    // Already decided on the server: keep the local field for display only.
    this.pending=[];this.confirmedTick=this.game.tick;this.confirmedSeq=fresh.ackSeq;this.result=fresh.result
    if(fresh.status==='done'&&fresh.result){this.run.status='done';this.run.result=fresh.result;this.error=''}
    else this.fatal='Матч завершён без результата. Вернитесь в Академию.'
    this.persist();return
   }
   const unconfirmed=this.pending.filter(c=>c.seq>fresh.ackSeq),confirmedTick=playerGameState(fresh).tick
   const kept=dropPending?[]:replayPlayerCommands(fresh,unconfirmed)
   this.run=fresh;this.pending=kept;this.confirmedTick=confirmedTick;this.confirmedSeq=fresh.ackSeq
   this.error='';this.nextSyncAt=0;this.persist()
  })().finally(()=>{this.resyncing=null})
  return this.resyncing
 }
 /** Bounded: at most `limitMs` (and a fixed number of requests). */
 async flush(limitMs=60000){
  let timer:ReturnType<typeof setTimeout>|undefined
  const expired=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Сервер пока не подтвердил ход. Последние приказы сохранены в браузере.')),limitMs)})
  const work=(async()=>{
   for(let i=0;i<12;i++){
    if(this.fatal)throw Error(this.fatal)
    if(this.resyncing)await this.resyncing.catch(()=>{})
    await this.sync();if(this.confirmedTick>=this.game.tick&&!this.pending.length)return
   }
   throw Error('Сервер продолжает проверку хода. Повторите сохранение.')
  })()
  try{await Promise.race([work,expired])}finally{clearTimeout(timer);work.catch(()=>{})}
 }
}
