import test from 'node:test'
import assert from 'node:assert/strict'
import {createArtilleryIconGesture,startArtilleryIconGesture,moveArtilleryIconGesture,endArtilleryIconGesture,cancelArtilleryIconGesture,brigadeArtilleryIconAnchor} from '../src/game/brigade/artillery-icon'
import {frontGeometry,rearPoint} from '../src/game/brigade/front'
import {worldProjection} from '../src/game/brigade/world'

const point={x:30,y:200}
const tap=(state:ReturnType<typeof createArtilleryIconGesture>,at:number,ready=true,duration=40)=>{
 assert.equal(startArtilleryIconGesture(state,1,point,at),true)
 return endArtilleryIconGesture(state,1,point,at+duration,ready)
}
test('two deliberate icon taps toggle once, including while the battery reloads',()=>{
 const state=createArtilleryIconGesture()
 assert.equal(tap(state,0,false),'none');assert.equal(tap(state,150,false),'toggle')
 assert.equal(state.active,null);assert.equal(state.lastTap,null)
 assert.equal(tap(state,250),'none');assert.equal(tap(state,400),'toggle')
 assert.equal(tap(state,600),'none');assert.equal(tap(state,1061),'none')
 assert.equal(tap(state,1200),'toggle')
})
test('dragging irreversibly disarms taps, reports aim only when ready, and never toggles on return',()=>{
 const state=createArtilleryIconGesture()
 assert.equal(tap(state,0),'none')
 startArtilleryIconGesture(state,1,point,100)
 moveArtilleryIconGesture(state,1,{x:point.x+9,y:point.y})
 moveArtilleryIconGesture(state,1,point)
 assert.equal(state.active!.moved,true);assert.equal(state.lastTap,null)
 assert.equal(endArtilleryIconGesture(state,1,point,200,true),'aim')
 assert.equal(tap(state,250),'none')
 startArtilleryIconGesture(state,1,point,350)
 assert.equal(endArtilleryIconGesture(state,1,{x:200,y:250},1000,false),'none')
 assert.equal(state.lastTap,null);assert.equal(tap(state,1100),'none')
 // Readiness is decided on release, so a drag may finish as reload completes.
 startArtilleryIconGesture(state,1,point,1200)
 assert.equal(endArtilleryIconGesture(state,1,{x:200,y:250},2100,true),'aim')
})
test('cancel, extra pointer, excessive hold and invalid times require a new tap pair',()=>{
 const state=createArtilleryIconGesture()
 tap(state,0);cancelArtilleryIconGesture(state);assert.equal(tap(state,100),'none')
 startArtilleryIconGesture(state,1,point,200)
 assert.equal(startArtilleryIconGesture(state,2,point,210),false)
 assert.equal(state.active,null);assert.equal(state.lastTap,null)
 assert.equal(endArtilleryIconGesture(state,1,point,250,true),'none')
 assert.equal(tap(state,300),'none');assert.equal(tap(state,400,true,651),'none')
 assert.equal(tap(state,1100),'none')
 startArtilleryIconGesture(state,1,point,1200)
 assert.equal(endArtilleryIconGesture(state,1,point,1199,true),'none')
 assert.equal(state.lastTap,null)
 startArtilleryIconGesture(state,1,point,1300)
 moveArtilleryIconGesture(state,1,{x:NaN,y:0})
 assert.equal(state.active,null);assert.equal(state.lastTap,null)
})
test('exact movement and timing boundaries distinguish taps from drags',()=>{
 const state=createArtilleryIconGesture()
 startArtilleryIconGesture(state,1,point,0)
 assert.equal(endArtilleryIconGesture(state,1,{x:point.x+8,y:point.y},650,true),'none')
 assert.equal(tap(state,1030,true,40),'toggle') // 420 ms between releases.
 startArtilleryIconGesture(state,1,point,1200)
 assert.equal(endArtilleryIconGesture(state,1,{x:point.x+8.01,y:point.y},1240,true),'aim')
})
test('native icon stays in both sides rear without changing any map projection or covering central reserves',()=>{
 for(const count of [3,5,7,9])for(const [width,height] of [[295,510],[360,700],[430,874],[560,1022]]){
  const blue=brigadeArtilleryIconAnchor(count,width,height,'blue'),red=brigadeArtilleryIconAnchor(count,width,height,'red')
  assert.ok(Math.abs(blue.x+red.x-width)<1e-8);assert.ok(Math.abs(blue.y-red.y)<1e-8)
  for(const side of ['blue','red'] as const){
   const before=worldProjection(count,width,height,side),front=frontGeometry(count,width,height,side),anchor=brigadeArtilleryIconAnchor(count,width,height,side)
   assert.deepEqual(worldProjection(count,width,height,side),before)
   assert.equal(anchor.hitSize,44)
   const rearLeft=side==='blue'?before.left:front.right,rearRight=side==='blue'?front.left:before.left+before.width
   assert.ok(anchor.x-22>=rearLeft-1e-8);assert.ok(anchor.x+22<=rearRight+1e-8)
   assert.ok(anchor.y-22>=front.top);assert.ok(anchor.y+22<=front.bottom)
   for(let i=0;i<count;i++){const reserve=rearPoint(i,count,width,height,side,count===3?2:1);assert.ok(Math.hypot(anchor.x-reserve.x,anchor.y-reserve.y)>30)}
  }
 }
})
