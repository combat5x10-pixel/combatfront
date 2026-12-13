import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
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

interface Session{frozen:FrozenBattle;hostState:GameState;hostHash:string;rewinds:number}
/** Mirrors GameScene's online host: own orders applied at input time through the
 * same input functions, guest orders applied on arrival through applyOpponentMove,
 * every application journaled, optional reload from a Firebase checkpoint. */
function playHostedBattle(seed:number,options:{ticks:number;rewindAt?:number;lostTicks?:number;terrainV2?:boolean}):Omit<Session,'hostHash'>{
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
async function session(seed:number,options:Parameters<typeof playHostedBattle>[1]):Promise<Session>{
 const s=playHostedBattle(seed,options);return {...s,hostHash:await battleStateHash(s.hostState)}
}

test('a recorded hosted battle reproduces from its log with the same SHA-256 state hash in 100 of 100 cases',async()=>{
 let ended=0,matches=0,rewound=0
 for(let seed=1;seed<=100;seed++){
  const s=await session(seed,{ticks:900,...(seed%10===0?{rewindAt:300,lostTicks:60}:{})})
  const built=buildVerdictPlan(s.frozen);assert.equal(built.ok,true,`seed ${seed}: ${!built.ok&&built.reason}`)
  if(!built.ok)continue
  const cp=startResim(built.plan);while(!advanceResim(cp,built.plan,100000).done);
  const out=await resimOutcome(cp)
  assert.equal(out.hash,s.hostHash,`seed ${seed}`);assert.equal(out.tick,s.hostState.tick);assert.equal(out.winner,s.hostState.winner)
  matches++;if(out.winner!=null)ended++;rewound+=s.rewinds
 }
 assert.equal(matches,100);assert.ok(rewound>=10,'host reloads are covered');assert.ok(ended>=1,'decisive battles are covered: '+ended)
})

test('checkpointed resimulation in ~2000-step portions with JSON round trips equals the continuous run',async()=>{
 let checked=0
 for(let seed=1;checked<3&&seed<200;seed++){
  const s=await session(seed,{ticks:4500,rewindAt:2100,lostTicks:120})
  if(s.hostState.tick<4100||!s.rewinds)continue;checked++
  const built=buildVerdictPlan(s.frozen);assert.equal(built.ok,true);if(!built.ok)continue
  const whole=startResim(built.plan);while(!advanceResim(whole,built.plan,1e9).done);
  let chunked=startResim(built.plan),portions=0
  for(;;){const r=advanceResim(chunked,built.plan,2000);portions++;if(r.done)break;assert.equal(r.steps,2000);chunked=JSON.parse(JSON.stringify(chunked))}
  assert.ok(portions>=2)
  const a=await resimOutcome(whole),b=await resimOutcome(chunked)
  assert.deepEqual(b,a);assert.equal(a.hash,s.hostHash)
  // Determinism: the same log run twice gives the same final hash (two full runs).
  const again=await verifyBattleInMemory(s.frozen,700);assert.equal(again.outcome?.hash,a.hash)
 }
})

test('hash excludes only presentation state and equals a plain SHA-256 of the canonical JSON',async()=>{
 const s=initGameState('blue');const h=await battleStateHash(s)
 assert.equal(h,createHash('sha256').update(JSON.stringify(canonicalBattleState(s))).digest('hex'))
 s.troopPercent=25;s.selectedBaseId='x';s.lastTap={col:1,row:1,time:9};s.stats.gameStartTime=42
 assert.equal(await battleStateHash(s),h)
 s.blueBases[0].troops+=1;assert.notEqual(await battleStateHash(s),h)
})

test('verdicts: matching claim confirms, a different claim is disputed with the server result, abandonment needs an unfinished log',async()=>{
 let decisive:Session|null=null
 for(let seed=1;seed<300&&!decisive;seed++){const s=await session(seed,{ticks:2500});if(s.hostState.winner!=null&&s.hostState.winner!=='draw')decisive=s}
 assert.ok(decisive,'a decisive scripted battle exists')
 const ok=await verifyBattleInMemory(decisive!.frozen);assert.equal(ok.status,'confirmed');assert.equal(ok.reason,'match')
 const loser=decisive!.hostState.winner==='blue'?'red':'blue'
 const lie=await verifyBattleInMemory({...decisive!.frozen,claim:{...(decisive!.frozen.claim as any),winner:loser}})
 assert.equal(lie.status,'disputed');assert.equal(lie.decision?.winner,decisive!.hostState.winner)
 const fakeAbandon=await verifyBattleInMemory({...decisive!.frozen,claim:{...(decisive!.frozen.claim as any),winner:loser,reason:'abandoned'}})
 assert.equal(fakeAbandon.status,'disputed')
 const unfinished=await session(5,{ticks:300});assert.equal(unfinished.hostState.winner,null)
 assert.equal((await verifyBattleInMemory(unfinished.frozen)).status,'confirmed')
 const claimedWin=await verifyBattleInMemory({...unfinished.frozen,claim:{winner:'blue',reason:'captured',tick:300,finishedAt:5}})
 assert.equal(claimedWin.status,'disputed');assert.equal(claimedWin.reason,'unfinished')
})

test('the order log is checked: limits, journal integrity, guest order scheduling and rule versions',async()=>{
 const base=(await session(8,{ticks:1500})).frozen
 const plan=buildVerdictPlan(base);assert.equal(plan.ok,true)
 const guestSide=(base.config as any).hostSide==='blue'?'red':'blue'
 const guestKeys=Object.entries(base.moves as Record<string,GameMove>).filter(([,m])=>m.side===guestSide).map(([k])=>k)
 assert.ok(guestKeys.length>2)
 // Over the per-side limit.
 const many:Record<string,GameMove>={...(base.moves as any)}
 for(let i=0;i<=BATTLE_ORDER_LIMIT_PER_SIDE;i++)many['-Z'+i]={side:'blue',type:'art_move',payload:{toX:1,toY:19} as any,sideSeq:10000+i,issuedTick:1,protocolRevision:PROTOCOL_REVISION,timestamp:1}
 assert.deepEqual((r=>!r.ok&&[r.status,r.reason])(buildVerdictPlan({...base,moves:many})),['disputed','order_limit'])
 // Host withholds a guest order.
 const journal=structuredClone(base.journal) as any,entries=journal.E0.e,keys=Object.keys(entries)
 const victim=keys.find(k=>guestKeys.includes(entries[k].m)&&(base.moves as any)[entries[k].m].issuedTick<300)!
 const rest=keys.filter(k=>k!==victim).map(k=>entries[k]);journal.E0.e=Object.fromEntries(rest.map((v,i)=>[journalEntryKey(i),v]))
 assert.deepEqual((r=>!r.ok&&r.reason)(buildVerdictPlan({...base,journal})),'order_not_applied')
 // Host delays a guest order beyond the bound or forges a missing move.
 const delayed=structuredClone(base.journal) as any,dk=Object.keys(delayed.E0.e).find(k=>guestKeys.includes(delayed.E0.e[k].m))!
 const all=Object.keys(delayed.E0.e);for(const k of all.slice(all.indexOf(dk)))delayed.E0.e[k].t+=5000
 assert.deepEqual((r=>!r.ok&&r.reason)(buildVerdictPlan({...base,journal:delayed})),'order_delay')
 const forged=structuredClone(base.journal) as any;forged.E0.e[journalEntryKey(Object.keys(forged.E0.e).length)]={m:'-nope',t:1499}
 assert.deepEqual((r=>!r.ok&&r.reason)(buildVerdictPlan({...base,journal:forged})),'journal_inconsistent')
 // A gap in the host schedule is an unknown schedule, not a host win.
 const gap=structuredClone(base.journal) as any;delete gap.E0.e['000000']
 assert.deepEqual((r=>!r.ok&&[r.status,r.reason])(buildVerdictPlan({...base,journal:gap})),['failed','journal_incomplete'])
 assert.deepEqual((r=>!r.ok&&r.reason)(buildVerdictPlan({...base,journal:undefined})),'journal_missing')
 assert.deepEqual((r=>!r.ok&&r.reason)(buildVerdictPlan({...base,config:{...(base.config as any),rulesRevision:999}})),'unsupported_rules')
 // timestamp is ignored by the server.
 const stamped=structuredClone(base.moves) as any;for(const m of Object.values(stamped) as any[])m.timestamp=123456
 const a=await verifyBattleInMemory(base),b=await verifyBattleInMemory({...base,moves:stamped});assert.deepEqual(b.outcome,a.outcome)
 // A decreasing issuedTick is never acceptable.
 assert.equal(guestOrderAcceptable({sideSeq:3,issuedTick:5,type:'deploy'} as GameMove,{seq:2,issued:6}),false)
 assert.equal(guestOrderAcceptable({sideSeq:3,issuedTick:6,type:'deploy'} as GameMove,{seq:2,issued:6}),true)
})
