import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultTactic} from '../src/game/tactics/domain'
import {readTacticDraft,writeTacticDraft,removeTacticDraft,tacticBaseFingerprint,tacticDraftConflicts,type TacticDraftContext} from '../src/game/tactics/drafts'
import {observeRegistryRead,type RegistryReadState} from '../src/game/registryLoading'
import {captureRoomInvite,takeRoomInvite,roomInviteUrl,validInviteCode} from '../src/game/roomInvite'
import {replayLoadMessage} from '../src/game/replayLoadStatus'
import {SceneManager} from '../src/engine/sceneManager'
import {Container} from 'pixi.js'
import type {AppHandles} from '../src/engine/app'
import type {Scene} from '../src/engine/scene'
const storage=()=>{const rows=new Map<string,string>();return {rows,getItem:(k:string)=>rows.get(k)??null,setItem:(k:string,v:string)=>{rows.set(k,v)},removeItem:(k:string)=>{rows.delete(k)}}}
const context:TacticDraftContext={owner:'owner-a',commander:'enemy:4',mode:'battalion',map:'any'}
test('tactic drafts survive navigation/reload and never cross owner, commander, mode or map',()=>{
 const store=storage(),plan=defaultTactic('enemy:4','battalion');const draft={revision:1 as const,plan:{...plan,name:'Незавершённый замысел'},base:tacticBaseFingerprint(plan),updatedAt:3}
 assert.equal(writeTacticDraft(context,draft,store),true)
 assert.deepEqual(readTacticDraft(context,store),draft)
 for(const c of [{...context,owner:'owner-b'},{...context,commander:'enemy:3' as const},{...context,mode:'brigade' as const},{...context,map:'valley-v1'}])assert.equal(readTacticDraft(c,store),undefined)
 assert.equal(tacticDraftConflicts(draft,plan),false)
 assert.equal(tacticDraftConflicts(draft,{...plan,version:2}),true)
 assert.equal(tacticDraftConflicts(draft,{...plan,intent:'Изменённый сервером замысел'}),true)
 assert.equal(removeTacticDraft(context,store),true);assert.equal(readTacticDraft(context,store),undefined)
})
test('partial empty text stays a draft; corrupt branches and unavailable storage are rejected safely',()=>{
 const store=storage(),plan=defaultTactic('enemy:4','battalion'),draft={revision:1 as const,plan:{...plan,name:''},base:tacticBaseFingerprint(plan),updatedAt:3}
 writeTacticDraft(context,draft,store);assert.equal(readTacticDraft(context,store)?.plan.name,'')
 const key=[...store.rows.keys()][0];store.setItem(key,JSON.stringify({...draft,plan:{...plan,branches:[null]}}));assert.equal(readTacticDraft(context,store),undefined)
 const unavailable={...store,setItem(){throw Error('quota')}};assert.equal(writeTacticDraft(context,draft,unavailable),false);assert.equal(readTacticDraft(context,{...unavailable,getItem:()=>null})?.plan.name,'');removeTacticDraft(context,store)
})
const tick=()=>new Promise(resolve=>setTimeout(resolve,10))
test('registry slow warning still accepts and displays the eventual real result',async()=>{
 const abort=new AbortController(),states:RegistryReadState[]=[],received:number[]=[];let resolve!:(n:number)=>void
 observeRegistryRead(new Promise<number>(done=>resolve=done),{signal:abort.signal,active:()=>true,apply:n=>received.push(n),state:s=>states.push(s),delayMs:1})
 await tick();assert.deepEqual(states,['loading','slow']);resolve(8);await tick();assert.deepEqual(received,[8]);assert.equal(states.at(-1),'ready')
})
test('registry discards stale account/navigation replies and reports errors distinctly',async()=>{
 for(const reason of ['abort','stale']){const abort=new AbortController(),states:RegistryReadState[]=[],received:number[]=[];let resolve!:(n:number)=>void,active=true
 observeRegistryRead(new Promise<number>(done=>resolve=done),{signal:abort.signal,active:()=>active,apply:n=>received.push(n),state:s=>states.push(s),delayMs:1})
 if(reason==='abort')abort.abort();else active=false;resolve(9);await tick();assert.deepEqual(received,[]);assert.deepEqual(states,['loading'])}
 const states:RegistryReadState[]=[];observeRegistryRead(Promise.reject(Error('offline')),{signal:new AbortController().signal,active:()=>true,apply:()=>assert.fail('error cannot apply data'),state:s=>states.push(s)});await tick();assert.deepEqual(states,['loading','error'])
})
test('invitations roundtrip only valid room hints, strip unrelated URL state, survive auth and expire',()=>{
 const store=storage();for(const code of ['AB23','SAB234','BAB234']){assert.equal(validInviteCode(code),true);const url=roomInviteUrl('https://game.example/path?qa=brigade&secret=abc#x',code);assert.equal(new URL(url).search,'?battle='+code);assert.equal(new URL(url).hash,'');assert.equal(captureRoomInvite(url,store,100),code);assert.equal(takeRoomInvite(store,200),code);assert.equal(takeRoomInvite(store,201),null)}
 for(const code of ['<script>','ABCD/../../../','AAAAA','SIIIII',''])assert.equal(validInviteCode(code),false)
 captureRoomInvite('https://example.test?battle=AB23',store,0);assert.equal(takeRoomInvite(store,31*60_000),null)
})
test('replay missing, incomplete, invalid, network and pending-sync have distinct actionable text',()=>{
 const messages=['missing','incomplete','invalid','error','pending-sync'].map(status=>replayLoadMessage(status as any));assert.equal(new Set(messages).size,5);assert.ok(messages.every(s=>s.length>20))
})
function sceneHarness(){const old=globalThis.window;Object.assign(globalThis,{window:new EventTarget()});const stage=new Container();const counts={start:0,stop:0};const app={stage,ticker:{stop(){counts.stop++},start(){counts.start++},add(){},remove(){}}};let retry=()=>{},lobby=()=>{},removed=0;const manager=new SceneManager({app} as unknown as AppHandles,(again,back)=>{retry=again;lobby=back;return{remove(){removed++}}});return{manager,stage,counts,retry:()=>retry(),lobby:()=>lobby(),removed:()=>removed,restore(){Object.assign(globalThis,{window:old});stage.destroy({children:true})}}}
test('scene mount failure cleans partial content and retry reuses the same navigation data',async()=>{
 const f=sceneHarness();let attempts=0,cleaned=0;const data={battle:'existing'};const received:unknown[]=[]
 try{f.manager.register('game',{mount:(_ctx,input)=>{received.push(input);if(++attempts===1)throw Error('injected mount failure')},unmount(){cleaned++}});await f.manager.goTo('game',data);assert.equal(cleaned,1);assert.equal(f.stage.children.length,0);f.retry();await tick();assert.deepEqual(received,[data,data]);assert.equal(f.stage.children.length,1);assert.equal(f.removed(),1)}finally{f.restore()}
})
test('obsolete failed scene cannot replace current screen with recovery; recovery can return to lobby',async()=>{
 const f=sceneHarness();let reject!:(e:Error)=>void,lobby=0
 try{f.manager.register('slow',{mount:()=>new Promise<void>((_,fail)=>reject=fail),unmount(){}});f.manager.register('lobby',{mount(){lobby++},unmount(){}});const first=f.manager.goTo('slow');await f.manager.goTo('lobby');reject(Error('obsolete'));await first;assert.equal(f.removed(),0);assert.equal(lobby,1)
 f.manager.register('broken',{mount(){throw Error('broken')},unmount(){}});await f.manager.goTo('broken');f.lobby();await tick();assert.equal(lobby,2);assert.equal(f.stage.children.length,1)}finally{f.restore()}
})
