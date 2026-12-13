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

import {session,type Session} from './battle-session-fixture'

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
