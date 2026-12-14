import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {GameScene} from '../src/scenes/GameScene'
import {BrigadeScene} from '../src/scenes/BrigadeScene'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {getMapDefinition} from '../src/core/maps/catalog'
import {battleCellCenter,beginBattleGesture,type BattleViewport} from '../src/core/battleGesture'
import {handleCapturedDrag,rejectedMoveReason} from '../src/core/mechanics/mechanic1/input'
import {battleStatusLog,networkDiagnostics} from '../src/game/networkDiagnostics'
import type {GameState,Outpost} from '../src/core/mechanics/mechanic1/game-types'
import type {GridCell} from '../src/core/types'

// Owner decision of 14 December 2026: no text messages over the battlefield in
// «Комбат» or «Комбриг» (online, training and bot battles), including refused
// orders. Statuses go only to the diagnostics the player opens.

const read=(path:string)=>readFileSync(path,'utf8')
const battleSources=['src/scenes/GameScene.ts','src/scenes/BrigadeScene.ts','src/core/mechanics/mechanic1/hud.ts',
  'src/core/mechanics/mechanic1/input.ts','src/core/mechanics/mechanic1/index.ts','src/ui/battleFeedback.ts','src/ui/artilleryHud.ts']
const method=(source:string,signature:string)=>{const start=source.indexOf(signature);assert.ok(start>=0,signature);let depth=0
  for(let i=source.indexOf('{',start);i<source.length;i++){if(source[i]==='{')depth++;else if(source[i]==='}'&&--depth===0)return source.slice(start,i+1)}
  throw Error('unterminated '+signature)}

test('battle sources have no transient text notice path over the field',()=>{
  for(const path of battleSources){
    const source=read(path)
    assert.doesNotMatch(source,/showCommandNotice|game-command-notice|commandNoticeTimer|rejectedMoveNotice|\bbr-notice\b|noticeUntil/,path)
  }
  assert.doesNotMatch(read('index.html'),/game-command-notice/,'the battlefield notice element is gone')
  const game=read('src/scenes/GameScene.ts')
  const report=method(game,'private reportStatus(')
  assert.doesNotMatch(report,/document|textContent|innerHTML|style/,'battle statuses are recorded, never drawn')
  assert.match(report,/reportBattleStatus\(/)
  const flash=method(game,'private flashRejectedTarget(')
  assert.doesNotMatch(flash,/textContent|innerHTML|innerText/)
  const feedback=read('src/ui/battleFeedback.ts')
  assert.doesNotMatch(feedback,/textContent|innerHTML|innerText|insertAdjacent|title\s*=/,'the refusal cue carries no text')
  const brigade=read('src/scenes/BrigadeScene.ts')
  const message=method(brigade,' private message(')
  assert.equal(message.match(/textContent/g)?.length,1,'only the pre-battle waiting screen writes the text in place')
  assert.match(message,/querySelector\('\.br-error'\)/)
  assert.match(message,/reportBattleStatus\('Комбриг'/)
  const network=method(brigade,' private updateNetworkStatus(')
  assert.match(network,/if\(this\.layout!=='battle'\)\{el\.textContent=text;return\}/,'only pre-battle layouts show link text')
  assert.doesNotMatch(network.slice(network.indexOf("if(this.layout!=='battle')")+60),/textContent=(?!'')/,'battle link state is wordless')
  assert.doesNotMatch(brigade,/this\.message\('Выберите (новое назначение|долю и район)/,'no tutorial hint on selecting a group')
})

interface FakeElement {tag:string;className:string;textContent:string;style:Record<string,string>;attributes:Record<string,string>;removed:boolean;
  setAttribute(k:string,v:string):void;remove():void;animate():void}
function fakeDocument(){
  const created:FakeElement[]=[],lookups:string[]=[]
  const body={children:[] as FakeElement[],append(el:FakeElement){this.children.push(el)}}
  const document={body,createElement(tag:string){const el:FakeElement={tag,className:'',textContent:'',style:{},attributes:{},removed:false,
      setAttribute(k,v){this.attributes[k]=v},remove(){this.removed=true},animate(){}};created.push(el);return el},
    getElementById(id:string){lookups.push(id);return null},querySelector(){return null},querySelectorAll(){return []}}
  return {document,created,lookups,body}
}
function withDocument(t:{after(fn:()=>void):void}){
  const saved=Object.getOwnPropertyDescriptor(globalThis,'document'),fake=fakeDocument()
  Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:fake.document})
  t.after(()=>{if(saved)Object.defineProperty(globalThis,'document',saved);else delete (globalThis as any).document})
  return fake
}
const outpost=(id:string,side:'blue'|'red',x:number,y:number,troops=30):Outpost=>({id,side,x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,
  buildDuration:0,connected:true,withdrawalLocked:false})

/** Offline (training/bot) battle scene receiving a real pointer release. */
function releaseDrag(state:GameState,from:GridCell,to:GridCell){
  const scene=new GameScene() as any,rect={left:10,top:20,width:540,height:960,right:550,bottom:980,x:10,y:20}
  Object.assign(scene,{gameState:state,mySide:'blue',isOffline:true,isHost:false,menuPaused:false,isEnding:false,academyPlay:null,
    ctx:{app:{gameCanvas:{hasPointerCapture:()=>false,releasePointerCapture(){},style:{}}}},pointerRect:rect,activePointerId:7})
  scene.captureReplayFrameNow=()=>{}
  const view:BattleViewport=scene.battleViewport()
  const start=battleCellCenter(from,view),end=battleCellCenter(to,view)
  scene.battleGesture=beginBattleGesture(state,7,start,view)
  assert.ok(scene.battleGesture,'gesture captured the own unit')
  scene.startFrom=from;scene.startPx=start.x;scene.startPy=start.y
  const columns=state.columns.length
  scene.onPointerUp({pointerId:7,clientX:rect.left+end.x,clientY:rect.top+end.y})
  assert.equal(state.columns.length,columns,'the refused order changes nothing')
  return {scene,view}
}
function assertWordlessRefusal(fake:ReturnType<typeof fakeDocument>,before:number,reason:RegExp){
  assert.ok(!fake.lookups.includes('game-command-notice'),'no notice element is looked up')
  assert.ok(fake.created.every(el=>el.textContent===''),'no element created during the battle carries text')
  const cues=fake.body.children.filter(el=>el.className==='battle-reject-cell')
  assert.equal(cues.length,1,'one wordless cue on the refused cell');assert.equal(cues[0].attributes['aria-hidden'],'true')
  assert.equal(cues[0].style.pointerEvents,'none')
  const log=battleStatusLog().slice(before)
  assert.equal(log.length,1,'the reason is kept for the diagnostics the player opens');assert.equal(log[0].error,true);assert.equal(log[0].mode,'Комбат')
  assert.match(log[0].text,reason)
  assert.deepEqual(networkDiagnostics().statuses.at(-1),log[0])
}

test('pinned unit refused a full withdrawal: no text over the field, a wordless cue and a diagnostics entry',t=>{
  const fake=withDocument(t)
  const state=initGameState('blue');state.outposts.push(outpost('pinned','blue',4,10),outpost('enemy','red',4,9));state.troopPercent=100
  const from={col:4,row:10},to={col:4,row:13}
  const half=structuredClone(state);half.troopPercent=50
  assert.ok(handleCapturedDrag(half,{kind:'outpost',id:'pinned',side:'blue'},to),'a partial withdrawal remains a valid order (rules unchanged)')
  const before=battleStatusLog().length
  releaseDrag(state,from,to)
  assertWordlessRefusal(fake,before,/связано боем/)
})

test('a cell that cannot be occupied (base or impassable terrain) is refused without any text',t=>{
  const fake=withDocument(t)
  const state=initGameState('blue'),[first,second]=state.blueBases
  let before=battleStatusLog().length
  releaseDrag(state,{col:first.x,row:first.y},{col:second.x,row:second.y})
  assertWordlessRefusal(fake,before,/база/)
  const terrain=withDocument(t)
  const rough=initGameState('blue',{match:createMatchConfig('floodplain-v1','blue',12345)}),source=rough.blueBases[0]
  const index=getMapDefinition(rough.match.mapId).cells.findIndex(cell=>!cell.layers.passable);assert.ok(index>=0)
  before=battleStatusLog().length
  releaseDrag(rough,{col:source.x,row:source.y},{col:index%10,row:Math.floor(index/10)})
  assertWordlessRefusal(terrain,before,/непроходима|маршрута/)
})

test('online sync and host errors are recorded for diagnostics, never drawn over the field',t=>{
  const fake=withDocument(t),scene=new GameScene() as any,before=battleStatusLog().length
  scene.reportStatus('Связь прервана. Приказ сохранён и будет отправлен повторно.',true)
  assert.deepEqual(fake.lookups,[]);assert.deepEqual(fake.created,[])
  assert.equal(battleStatusLog().length,before+1)
})

test('brigade battle: refusals, model notices and link loss write no text into the battle screen',t=>{
  withDocument(t)
  const writes:string[]=[],network={dataset:{} as Record<string,string>,textContent:'',attributes:{} as Record<string,string>,
    setAttribute(k:string,v:string){this.attributes[k]=v}}
  const scene=new BrigadeScene() as any
  Object.assign(scene,{data:{code:'BTEST1',offline:false},layout:'battle',host:false,syncConflict:false,lastConnection:Date.now()-9000,lastHostSnapshotAt:null,
    root:{querySelector:(selector:string)=>selector==='.br-error'?null:selector==='.br-network'?network:new Proxy({},{set(_o,key,value){writes.push(`${selector}.${String(key)}=${value}`);return true}})}})
  const before=battleStatusLog().length
  scene.message('Нет проходимого маршрута к этой клетке. Выберите другую позицию в тылу.')
  scene.message('Приказ комбрига: обороняться',false)
  scene.updateNetworkStatus()
  assert.deepEqual(writes,[],'nothing is written into the battle screen')
  assert.equal(network.textContent,'');assert.equal(network.dataset.link,'lost','link loss is shown by a wordless marker')
  const log=battleStatusLog().slice(before)
  assert.deepEqual(log.map(x=>[x.mode,x.error]),[['Комбриг',true],['Комбриг',false],['Комбриг',true]])
  assert.equal(scene.lastNoticeText,'Нет проходимого маршрута к этой клетке. Выберите другую позицию в тылу.','the player-opened command menu keeps the last refusal')
  scene.lastConnection=Date.now();scene.lastHostSnapshotAt=performance.now();scene.updateNetworkStatus()
  assert.equal(network.dataset.link,undefined)
})

test('the refusal reason for diagnostics names a pinned unit and does not change the battle',()=>{
  const state=initGameState('blue');state.outposts.push(outpost('pinned','blue',4,10),outpost('enemy','red',4,9));state.troopPercent=100
  const before=JSON.stringify(state)
  assert.match(rejectedMoveReason(state,{kind:'outpost',id:'pinned',side:'blue'},{col:4,row:13},false),/связано боем/)
  assert.equal(JSON.stringify(state),before)
})
