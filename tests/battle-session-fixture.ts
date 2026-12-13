import assert from 'node:assert/strict'
import {PROTOCOL_REVISION,type GameMove,type MapId,type Side} from '../src/core/types'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {handleDrag,handleTap} from '../src/core/mechanics/mechanic1/input'
import {applyRemoteMove} from '../src/core/mechanics/mechanic1/remote-move'
import {createGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {createFirebaseMatchConfig} from '../src/firebase/terrainConfig'
import {checkpointFirebasePayload} from '../src/firebase/checkpointPayload'
import {parseGameCheckpoint} from '../src/firebase/syncValidation'
import {hydrateOnlineBattleSnapshot} from '../src/game/onlineBattleLimits'
import type {GameState} from '../src/core/mechanics/mechanic1/game-types'
import {
 advanceResim,battleStateHash,buildVerdictPlan,canonicalBattleState,firebaseNormalized,guestOrderAcceptable,journalEntryKey,
 loggedHostPayload,resimOutcome,startResim,verifyBattleInMemory,BATTLE_ORDER_LIMIT_PER_SIDE,type FrozenBattle,
} from '../src/game/battleJournal'

/** Deterministic xorshift for scripted players. */
const rng=(seed:number)=>{let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296}}
const MAPS:MapId[]=['flat-v1','valley-v1','highlands-v1','ravines-v1','mining-v1','floodplain-v1']

export interface Session{frozen:FrozenBattle;hostState:GameState;hostHash:string;rewinds:number}
/** Mirrors GameScene's online host: own orders applied at input time through the
 * same input functions, guest orders applied on arrival through applyOpponentMove,
 * every application journaled, optional reload from a Firebase checkpoint. */
export function playHostedBattle(seed:number,options:{ticks:number;rewindAt?:number;lostTicks?:number;terrainV2?:boolean}):Omit<Session,'hostHash'>{
 const random=rng(seed),hostSide:Side=seed%2?'red':'blue',guestSide:Side=hostSide==='blue'?'red':'blue'
 const room=createFirebaseMatchConfig(MAPS[seed%MAPS.length],hostSide,true,seed*7919,options.terrainV2??seed%3!==0)
 const config={...room,battleLimits:1 as const}
 const moves:Record<string,GameMove>={},journal:Record<string,any>={}
 let keyN=0;const key=()=>'-M'+String(keyN++).padStart(10,'0')
 let state=initGameState(hostSide,{match:config})
 let epochN=0,entryN=0,epoch=''
 const lastSideSeq={blue:0,red:0},guestLast={seq:0,issued:0}
 let hostSeq=0,guestSeq=0,guestIssued=0,guestArrive=0
 const openEpoch=(t:number,k:0|1,a:0|1)=>{epoch='E'+(epochN++);entryN=0;journal[epoch]={h:{v:1,t,b:lastSideSeq.blue,r:lastSideSeq.red,x:1,k,a,at:1000+epochN},e:{}}}
 const journalEntry=(m:string,t:number)=>{journal[epoch].e[journalEntryKey(entryN++)]={m,t}}
 openEpoch(0,0,1)
 const inflight:{arrive:number;id:string;move:GameMove}[]=[]
 let checkpoint:{tick:number;state:unknown;seq:{blue:number;red:number};a:0|1}|null=null
 let rewinds=0,reloaded=false
 const cell=()=>({col:Math.floor(random()*10),row:Math.floor(random()*20)})
 const hostOrder=()=>{
  const r=random();state.troopPercent=[25,50,75,100][Math.floor(random()*4)]
  const bases=hostSide==='blue'?state.blueBases:state.redBases,art=hostSide==='blue'?state.blueArt:state.redArt
  const enemyArt=hostSide==='blue'?state.redArt:state.blueArt
  let action=null
  if(r<.55){const own=[...bases,...state.outposts.filter(o=>o.side===hostSide&&o.troops>0)];const from=own[Math.floor(random()*own.length)]
   if(from)action=handleDrag(state,{col:from.x,row:from.y},random()<.5?{col:Math.round(enemyArt.x),row:Math.round(enemyArt.y)+(hostSide==='blue'?1:-1)}:cell())}
  else if(r<.85)action=handleDrag(state,{col:Math.round(art.x),row:Math.round(art.y)},random()<.4?{col:Math.round(enemyArt.x),row:Math.round(enemyArt.y)}:cell())
  else action=handleTap(state,{col:Math.floor(random()*10),row:hostSide==='blue'?19:0})
  if(!action)return
  const id=key(),move:GameMove={side:hostSide,type:action.type as GameMove['type'],payload:loggedHostPayload(action.type,action.payload as any) as any,sideSeq:++hostSeq,issuedTick:state.tick,protocolRevision:PROTOCOL_REVISION,timestamp:1}
  lastSideSeq[hostSide]=hostSeq;moves[id]=move;journalEntry(id,state.tick)
 }
 const guestOrder=()=>{
  // A guest issues from its own (lagging) clock; payloads may be impossible.
  const r=random(),issued=guestIssued=Math.max(guestIssued,state.tick-Math.floor(random()*8))
  const bases=guestSide==='blue'?state.blueBases:state.redBases,from=bases[Math.floor(random()*bases.length)]
  const payload=r<.6?{fromX:from.x,fromY:from.y,...(c=>({toX:c.col,toY:c.row}))(cell()),percentage:[25,50,75,100][Math.floor(random()*4)]}
   :r<.9?{fromX:0,fromY:0,...(c=>({toX:c.col,toY:c.row}))(cell())}:{toX:Math.floor(random()*10),toY:guestSide==='blue'?19:0}
  const type=r<.6?'deploy':r<.9?'artillery':'art_move'
  const id=key(),move:GameMove={side:guestSide,type,payload:payload as any,sideSeq:++guestSeq,issuedTick:issued,protocolRevision:PROTOCOL_REVISION,timestamp:2}
  moves[id]=move;// The ordered outbox delivers one side's orders in sequence.
  inflight.push({arrive:guestArrive=Math.max(guestArrive,state.tick+1+Math.floor(random()*12)),id,move})
 }
 const flushGuest=()=>{
  if(state.phase!=='playing')return
  const due=inflight.filter(f=>f.arrive<=state.tick&&f.move.sideSeq>lastSideSeq[guestSide]).sort((a,b)=>a.move.sideSeq-b.move.sideSeq)
  for(const f of due){
   if(!guestOrderAcceptable(f.move,guestLast)){continue}
   applyRemoteMove(state,{...f.move,id:f.id})
   lastSideSeq[guestSide]=f.move.sideSeq;guestLast.seq=f.move.sideSeq;guestLast.issued=f.move.issuedTick
   journalEntry(f.id,state.tick)
  }
 }
 while(state.tick<options.ticks&&state.winner==null){
  if(random()<.03)hostOrder()
  if(random()<.03)guestOrder()
  if(options.rewindAt!==undefined&&state.tick===options.rewindAt&&!checkpoint){
   const a:0|1=random()<.5?1:0
   const wire=checkpointFirebasePayload({tick:state.tick,lastMoveKey:null,lastSideSeq:{...lastSideSeq},state:createGameSnapshot(state),updatedAt:1},!!a)
   checkpoint={tick:state.tick,state:parseGameCheckpoint(firebaseNormalized(JSON.parse(JSON.stringify(wire))))!.state,seq:{...lastSideSeq},a}
  }
  if(checkpoint&&!reloaded&&state.tick===checkpoint.tick+(options.lostTicks??40)){
   // Reload: the tab loses everything after the checkpoint; guest orders after the
   // cursor are delivered again, own lost orders stay in the log but never apply.
   reloaded=true;rewinds++
   const fresh=initGameState(hostSide,{match:config});assert.equal(hydrateOnlineBattleSnapshot(fresh,structuredClone(checkpoint.state),hostSide),true)
   state=fresh;lastSideSeq.blue=checkpoint.seq.blue;lastSideSeq.red=checkpoint.seq.red
   guestLast.seq=lastSideSeq[guestSide];guestLast.issued=Math.max(0,...Object.values(moves).filter(m=>m.side===guestSide&&m.sideSeq<=guestLast.seq).map(m=>m.issuedTick))
   for(const f of inflight)if(f.move.sideSeq>lastSideSeq[guestSide])f.arrive=Math.min(f.arrive,state.tick+5)
   openEpoch(checkpoint.tick,1,checkpoint.a)
   continue
  }
  flushGuest()
  updateGameState(state,.05,{exhaustionDraw:true})
 }
 const ended=state.winner!=null
 return {hostState:state,rewinds,frozen:{revision:1,code:'AB'+String(seed%100).padStart(2,'0'),createdAt:1,config:room,players:{blue:'u-blue',red:'u-red'},moves,journal,
  claim:{winner:ended?state.winner:guestSide===hostSide?'blue':hostSide,reason:ended?state.endReason:'abandoned',tick:state.tick,finishedAt:5}}}
}
export async function session(seed:number,options:Parameters<typeof playHostedBattle>[1]):Promise<Session>{
 const s=playHostedBattle(seed,options);return {...s,hostHash:await battleStateHash(s.hostState)}
}

