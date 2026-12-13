import test from 'node:test'
import assert from 'node:assert/strict'
import {OrderedOutbox} from '../src/game/orderedOutbox'
import {SnapshotFreshness} from '../src/game/snapshotFreshness'
import {networkDiagnostics,presentCommandTimings} from '../src/game/networkDiagnostics'
import {GameScene} from '../src/scenes/GameScene'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createFirebaseMatchConfig} from '../src/firebase/terrainConfig'
import {createGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {PROTOCOL_REVISION} from '../src/core/types'
import {BrigadePresentation,presentedFrontContacts} from '../src/game/brigade/networkPresentation'
import {frontContacts} from '../src/game/brigade/contacts'
import {createBrigade} from '../src/game/brigade/model'

function memory(){const rows=new Map<string,string>();return {getItem:(k:string)=>rows.get(k)??null,setItem:(k:string,v:string)=>{rows.set(k,v)}}}

test('outbox persists first, serializes dispatch and keeps transport confirmation distinct from host processing',async()=>{
 const store=memory(),box=new OrderedOutbox<{seq:number}>('orders',store,'test')
 box.enqueue('serial-1',{seq:1});box.enqueue('serial-2',{seq:2})
 let release!:(id:string)=>void;const sent:string[]=[]
 const send=async(row:any)=>{assert.match(store.getItem('orders')!,new RegExp(row.id));sent.push(row.id);return row.id==='serial-1'?new Promise<string>(resolve=>release=resolve):'remote-2'}
 const flight=box.flush(send);await box.flush(send)
 assert.deepEqual(sent,['serial-1'],'a second flush cannot overtake the unresolved first request')
 release('remote-1');await flight
 assert.deepEqual(sent,['serial-1','serial-2']);assert.equal(box.entries.length,2,'stored does not mean applied')
 box.close()
 const restored=new OrderedOutbox<{seq:number}>('orders',store,'test');let retries=0
 await restored.flush(async()=>{retries++;return ''});assert.equal(retries,0,'stored commands wait for host ACK after reload')
 restored.acknowledge(row=>row.payload.seq<=1);assert.deepEqual(restored.entries.map(x=>x.payload.seq),[2])
 restored.acknowledge(()=>true,()=>({accepted:false,reason:'Обстановка изменилась'}))
 presentCommandTimings();const timing=networkDiagnostics().commands.find(x=>x.id==='serial-2')!
 assert.equal(timing.phase,'rejected');assert.ok(timing.presented!>=timing.processed!);assert.equal(store.getItem('orders'),'[]')
})

test('lost response retries the same durable identity and payload; reconnect ACK can arrive before retry reply',async t=>{
 let clock=1000;t.mock.method(Date,'now',()=>clock)
 const store=memory(),first=new OrderedOutbox<{seq:number}>('orders',store,'test')
 first.enqueue('lost-reply',{seq:7});const sent:any[]=[]
 await first.flush(async row=>{sent.push({id:row.id,payload:row.payload});throw Error('response lost after server commit')})
 first.close();clock+=1001
 const second=new OrderedOutbox<{seq:number}>('orders',store,'test');let release!:(id:string)=>void
 const retry=second.flush(row=>{sent.push({id:row.id,payload:row.payload});return new Promise(resolve=>release=resolve)})
 assert.deepEqual(sent,[{id:'lost-reply',payload:{seq:7}},{id:'lost-reply',payload:{seq:7}}])
 second.acknowledge(()=>true,()=>({accepted:true}));release('remote-7');await retry
 assert.equal(second.entries.length,0);assert.equal(networkDiagnostics().commands.find(x=>x.id==='lost-reply')?.phase,'applied','late transport response cannot replace the authoritative result')
})

test('failed local persistence prevents send and repeated identical brigade intent retains one pending ID',async()=>{
 const broken=new OrderedOutbox('broken',{getItem:()=>null,setItem:()=>{throw Error('quota')}},'test')
 assert.throws(()=>broken.enqueue('storage-error',{x:1}),/quota/)
 let calls=0;await broken.flush(async()=>{calls++;return 'bad'});assert.equal(calls,0)
 const box=new OrderedOutbox('normal',memory(),'test');const first=box.enqueue('intent-1',{x:1},'same-intent')
 assert.equal(box.enqueue('intent-2',{x:1},'same-intent'),first);assert.equal(box.entries.length,1)
})

test('production host orders same-frame arrivals by sequence and advances ACK only after processing',()=>{
 const config=createFirebaseMatchConfig('flat-v1','blue',true,17,true),scene=new GameScene() as any
 Object.assign(scene,{gameState:initGameState('blue',{match:config}),mySide:'blue',isHost:true,isOffline:false})
 const processed:number[]=[];scene.mechanic={...scene.mechanic,applyOpponentMove:(_:any,move:any)=>{processed.push(move.sideSeq);return move.sideSeq===1}};scene.captureReplayFrameNow=()=>{}
 const move=(seq:number)=>({id:String(seq).padStart(16,'0'),protocolRevision:PROTOCOL_REVISION,side:'red',sideSeq:seq,issuedTick:0,timestamp:seq,type:'deploy',payload:{fromX:4,fromY:0,toX:3,toY:0,percentage:25}})
 scene.processGuestCommand(move(2));scene.processGuestCommand(move(1));scene.processGuestCommand(move(1))
 assert.equal(scene.lastSideSeq.red,0);assert.equal(scene.pendingCommands.length,2)
 scene.flushGuestCommands();assert.deepEqual(processed,[1,2]);assert.equal(scene.lastSideSeq.red,2)
 scene.processGuestCommand(move(1));scene.flushGuestCommands();assert.deepEqual(processed,[1,2])
})

test('production guest stops prediction after one second without snapshots and resumes only from a new checkpoint',()=>{
 let clock=0;const freshness=new SnapshotFreshness(()=>clock),config=createFirebaseMatchConfig('flat-v1','blue',true,17,true)
 const scene=new GameScene() as any,game=initGameState('red',{match:config})
 Object.assign(scene,{gameState:game,mySide:'red',isHost:false,isOffline:false,config,checkpointFreshness:freshness,ctx:{app:{gameCanvas:{}}},abort:new AbortController()})
 const notices:string[]=[]
 scene.renderFrame=()=>{};scene.showCommandNotice=(message:string)=>notices.push(message);scene.captureReplayFrameNow=()=>{};scene.mechanic={...scene.mechanic,updateHud:()=>{}}
 scene.update(.05);assert.equal(game.tick,0,'no prediction before the first confirmed checkpoint')
 freshness.confirm()
 for(let i=0;i<600;i++){clock+=50;scene.update(.05)}
 assert.equal(game.tick,20,'600 disconnected frames cannot extrapolate 30 seconds of battle')
 const authoritative=initGameState('blue',{match:config});authoritative.tick=40;authoritative.time=2
 const noticesBeforeRecovery=[...notices]
 assert.equal(scene.applyCheckpoint({tick:40,state:createGameSnapshot(authoritative),lastMoveKey:null,lastSideSeq:{blue:0,red:0},updatedAt:1}),true)
 assert.equal(scene.staleNotice,false);assert.deepEqual(notices,noticesBeforeRecovery,'successful recovery does not display a technical popup')
 clock+=50;scene.update(.05);assert.equal(game.tick,41)
})

test('production host pauses after prolonged unpublished state while recovery attempts remain possible',()=>{
 const config=createFirebaseMatchConfig('flat-v1','blue',true,17,true),scene=new GameScene() as any,game=initGameState('blue',{match:config})
 Object.assign(scene,{gameState:game,mySide:'blue',isHost:true,isOffline:false,config,hostLastConfirmed:performance.now()-9000,hostLastRecoveryAttempt:-Infinity})
 let attempts=0;scene.renderFrame=()=>{};scene.showCommandNotice=()=>{};scene.publishCheckpointNow=()=>{attempts++;return Promise.resolve()}
 scene.update(.2);assert.equal(game.tick,0);assert.equal(attempts,1);scene.update(.2);assert.equal(attempts,1,'frozen frames do not hammer the endpoint')
})

test('brigade presentation interpolates friendlies without modifying canonical state or enemy observations',()=>{
 const before=createBrigade({count:9,seed:23,difficulty:'exam',officers:'people'}),after=structuredClone(before)
 before.tick=10;after.tick=20
 before.sectors[0].game.columns=[{id:'friendly',side:'blue',troops:10,x:1,y:2},{id:'enemy',side:'red',troops:10,x:1,y:4}] as any
 after.sectors[0].game.columns=[{id:'friendly',side:'blue',troops:10,x:3,y:2},{id:'enemy',side:'red',troops:10,x:3,y:4}] as any
 before.convoys=[{id:1,side:'blue',from:0,to:1,amount:10,kind:'rear',elapsed:2,duration:10,route:[{x:0,y:0},{x:1,y:0}]}];after.convoys=structuredClone(before.convoys);after.convoys[0].elapsed=4
 const hash=JSON.stringify(after),presentation=new BrigadePresentation();presentation.accept(before,0);presentation.accept(after,1000)
 const view=presentation.view(after,'blue',1500)
 assert.equal(view.sectors[0].game.blueArt,after.sectors[0].game.blueArt,'artillery hit target stays at its canonical location');assert.equal(view.convoys[0].elapsed,3);assert.equal(view.sectors[0].game.columns[0].x,2);assert.equal(view.sectors[0].game.columns[1],after.sectors[0].game.columns[1])
 const canonicalContacts=frontContacts(after.sectors[0].game,'blue'),paintedContacts=presentedFrontContacts(after.sectors[0].game,view.sectors[0].game,'blue')
 assert.deepEqual(paintedContacts.filter(c=>!c.friendly),canonicalContacts.filter(c=>!c.friendly),'interpolation cannot alter which enemy observations are visible')
 assert.equal(paintedContacts.find(c=>c.id==='friendly')!.x,2)
 assert.equal(JSON.stringify(after),hash);assert.equal(presentation.view(after,'blue',2000),after)
 const other=structuredClone(after);other.config.seed++;presentation.accept(other,2100);assert.equal(presentation.view(other,'blue',2150),other)
})

test('command latency includes delayed delivery independently of local frame timing',async t=>{
 let clock=10000;t.mock.method(performance,'now',()=>clock)
 const box=new OrderedOutbox('latency',memory(),'test');box.enqueue('delayed-network-command',{seq:1})
 await box.flush(async()=>{clock+=1000;return 'remote-latency'})
 clock+=40;box.acknowledge(()=>true,()=>({accepted:true}));clock+=16;presentCommandTimings()
 const row=networkDiagnostics().commands.find(x=>x.id==='delayed-network-command')!
 assert.equal(row.processed!-row.at,1040);assert.equal(row.presented!-row.at,1056)
 assert.ok(networkDiagnostics().commandToProcessed!.p95>=1040)
})
