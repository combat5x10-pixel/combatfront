import test from 'node:test'
import assert from 'node:assert/strict'
import {getWorldTexture} from '../src/game/brigade/world-texture'

test('strategic atlas holds at most two source bands beside the base texture',async()=>{
 const originalImage=globalThis.Image,originalDocument=globalThis.document
 let live=0,peak=0,loaded=0
 class ImageDouble {
  naturalWidth=0;naturalHeight=0;decoding='';onload:(()=>void)|null=null;onerror:(()=>void)|null=null;private value=''
  set src(value:string){
   if(this.value){live--;this.naturalWidth=0}
   this.value=value
   if(value){live++;loaded++;peak=Math.max(peak,live);this.naturalWidth=100;this.naturalHeight=200;queueMicrotask(()=>this.onload?.())}
  }
  get src(){return this.value}
  async decode(){}
 }
 const context={drawImage(){},clearRect(){},fillRect(){},save(){},restore(){},translate(){},rotate(){},createLinearGradient(){return {addColorStop(){}}}}
 globalThis.Image=ImageDouble as any
 globalThis.document={createElement(){return {width:0,height:0,getContext:()=>context}}} as any
 try{
  let texture=getWorldTexture()
  for(let i=0;i<200&&texture.width!==1880;i++){await new Promise(resolve=>setTimeout(resolve,1));texture=getWorldTexture()}
  assert.equal(texture.width,1880,'the same complete atlas is eventually available')
  assert.equal(loaded,19,'base, nine landscape bands and nine tactical surfaces')
  assert.ok(peak<=3,`peak decoded sources: ${peak}`)
  assert.equal(live,1,'temporary image sources released after compositing')
 }finally{globalThis.Image=originalImage;globalThis.document=originalDocument}
})
