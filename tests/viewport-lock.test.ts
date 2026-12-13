import test from 'node:test'
import assert from 'node:assert/strict'
import {lockedViewportSize, installViewportLock, VIEWPORT_SETTLED} from '../src/engine/lockedViewport'
import {fitCombatViewport} from '../src/engine/viewport'
import {brigadeDistrictLayout} from '../src/game/brigade/layout'

test('stale iPhone keyboard offsets cannot displace a district or change its reference geometry',()=>{
 for(const [width,height] of [[320,568],[390,844],[430,932],[844,390]]) {
  const visual={width,height,scale:1,offsetTop:height/2,offsetLeft:70}
  const size=lockedViewportSize(width,height,visual),safe={top:0,right:0,bottom:0,left:0}
  const actual=brigadeDistrictLayout(size.width,size.height,safe),expected=fitCombatViewport(width,height,safe)
  for(const key of ['left','top','width','height','scale'] as const)assert.equal(actual[key],expected[key])
  assert.ok(actual.top+actual.height<=height+.001)
 }
})
test('browser scale is not applied a second time and keyboard size remains bounded',()=>{
 assert.deepEqual(lockedViewportSize(390,844,{width:195,height:422,scale:2}),{width:390,height:844})
 assert.deepEqual(lockedViewportSize(390,844,{width:390,height:340,scale:1}),{width:390,height:340})
 assert.deepEqual(lockedViewportSize(390,844,{width:0,height:NaN,scale:NaN}),{width:390,height:844})
})
test('pinch is blocked, single-finger input survives, viewport repairs are coalesced',()=>{
 const old={window:globalThis.window,document:globalThis.document,HTMLElement:globalThis.HTMLElement,requestAnimationFrame:globalThis.requestAnimationFrame}
 const frames:Array<FrameRequestCallback>=[]
 class Element {isContentEditable=false;matches(){return true}}
 const doc=Object.assign(new EventTarget(),{activeElement:null as any,hidden:false})
 let scrolls=0,updates=0
 const win=Object.assign(new EventTarget(),{scrollX:0,scrollY:250,scrollTo(){scrolls++;this.scrollY=0},setTimeout})
 Object.assign(globalThis,{window:win,document:doc,HTMLElement:Element,requestAnimationFrame:(cb:FrameRequestCallback)=>frames.push(cb)})
 try{
  installViewportLock();win.addEventListener(VIEWPORT_SETTLED,()=>updates++)
  for(const [type,count,blocked] of [['touchstart',1,false],['touchmove',2,true],['touchstart',2,true]] as const){
   const event=Object.assign(new Event(type,{cancelable:true}),{touches:Array(count).fill({})})
   doc.dispatchEvent(event);assert.equal(event.defaultPrevented,blocked)
  }
  const gesture=new Event('gesturestart',{cancelable:true});doc.dispatchEvent(gesture);assert.equal(gesture.defaultPrevented,true)
  for(let i=0;i<25;i++)win.dispatchEvent(new Event('pageshow'))
  assert.equal(frames.length,1);frames.shift()!(0);assert.equal(updates,1);assert.equal(scrolls,1)
  doc.activeElement=new Element();win.scrollY=180;win.dispatchEvent(new Event('pageshow'));frames.shift()!(0)
  assert.equal(scrolls,1,'typing must not fight the keyboard')
 }finally{Object.assign(globalThis,old)}
})
