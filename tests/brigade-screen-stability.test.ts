import test from 'node:test'
import assert from 'node:assert/strict'
import {BrigadeScene} from '../src/scenes/BrigadeScene'
import {createBrigade} from '../src/game/brigade/model'
import {auth} from '../src/firebase/config'

test('front cannot pinch or pan and pointer movement does not repeatedly read layout',()=>{
 const scene=new BrigadeScene() as any
 let reads=0
 const captured=new Set<number>()
 scene.state=createBrigade({count:3,seed:42,difficulty:'basic',officers:'ai'})
 scene.canvas={getBoundingClientRect(){reads++;return {left:0,top:0}},setPointerCapture(id:number){captured.add(id)},hasPointerCapture:(id:number)=>captured.has(id),releasePointerCapture(id:number){captured.delete(id)}}
 const pointer=(id:number,x:number,y:number,primary=true)=>({pointerId:id,clientX:x,clientY:y,isPrimary:primary,pointerType:'touch',button:0})
 scene.pointerDown(pointer(1,50,50))
 for(let i=0;i<100;i++)scene.pointerMove(pointer(1,50+i,50+i))
 assert.equal(reads,1)
 assert.deepEqual(scene.camera,{scale:1,x:0,y:0})
 scene.pointerDown(pointer(2,200,200,false))
 assert.equal(scene.pointers.size,0);assert.equal(captured.size,0)
 scene.pointerDown(pointer(3,50,50));assert.equal(scene.pointers.size,1,'next normal touch still works')
})

test('late poll from an exited room cannot overwrite a newly mounted battle or its request flag',async()=>{
 const originalFetch=globalThis.fetch,originalUser=auth.currentUser
 let respond!:(value:Response)=>void,requested!:()=>void
 const started=new Promise<void>(r=>requested=r)
 Object.assign(auth,{currentUser:{uid:'qa',getIdToken:async()=> 'qa-test-token'}})
 globalThis.fetch=async()=>{requested();return new Promise<Response>(r=>respond=r)}
 const scene=new BrigadeScene() as any,oldActivation=new AbortController()
 scene.abort=oldActivation;scene.data={code:'OLD'};scene.root={};scene.state=null
 try{
  const pending=scene.poll();await started
  const newActivation=new AbortController(),newState={marker:'current battle'}
  scene.abort=newActivation;scene.state=newState;scene.data={code:'NEW'};scene.polling=true
  respond(new Response(JSON.stringify({status:'playing',host:false,me:{side:'red',sector:1},snapshot:{marker:'old battle'},version:999}),{headers:{'Content-Type':'application/json'}}))
  await pending
  assert.equal(scene.state,newState);assert.equal(scene.polling,true)
  assert.equal(scene.version,0);assert.equal(scene.room,null)
 }finally{globalThis.fetch=originalFetch;Object.assign(auth,{currentUser:originalUser})}
})
