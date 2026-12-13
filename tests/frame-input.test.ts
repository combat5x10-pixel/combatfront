import test from 'node:test'
import assert from 'node:assert/strict'
import {BattlePresentation} from '../src/ui/battlePresentation'
import {GameScene} from '../src/scenes/GameScene'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {BrigadePresentation} from '../src/game/brigade/networkPresentation'
import {createBrigade} from '../src/game/brigade/model'

test('rapid gestures do not repaint between ticker frames or allow browser selection', t=>{
 const scene=new GameScene() as any
 const canvas=Object.assign(new EventTarget(),{
  setPointerCapture(){},hasPointerCapture(){return false},
  getBoundingClientRect(){return {left:0,top:0,width:540,height:960}}
 })
 const previous={window:globalThis.window,document:globalThis.document}
 Object.assign(globalThis,{window:new EventTarget(),document:new EventTarget()})
 const abort=new AbortController()
 try{
  let paints=0,prevented=0
  Object.assign(scene,{ctx:{app:{gameCanvas:canvas}},inputReady:true,gameState:initGameState('blue'),mySide:'blue',renderFrame(){paints++}})
  scene.setupInput(abort.signal)
  const {x,y}=scene.gameState.blueBases[0]
  for(let id=1;id<=20;id++){
   const pointer=(type:string)=>Object.assign(new Event(type,{cancelable:true}),{pointerType:'touch',pointerId:id,clientX:(x+.5)*54,clientY:scene.mechanic.topBarH+(y+.5)*scene.fieldH/20,isPrimary:true})
   if(!canvas.dispatchEvent(pointer('pointerdown')))prevented++
   assert.ok(scene.battleGesture)
   canvas.dispatchEvent(pointer('pointercancel'))
   assert.equal(scene.battleGesture,null)
  }
  t.diagnostic(JSON.stringify({paints,prevented}))
  assert.equal(paints,0)
  assert.equal(prevented,20)
  for(const name of ['selectstart','contextmenu','dragstart']){
   assert.equal(canvas.dispatchEvent(new Event(name,{cancelable:true})),false)
   assert.equal(document.dispatchEvent(new Event(name,{cancelable:true})),true)
  }
  abort.abort()
  assert.equal(canvas.dispatchEvent(new Event('selectstart',{cancelable:true})),true)
 }finally{abort.abort();Object.assign(globalThis,previous)}
})

test('an early brigade snapshot continues from the displayed position',t=>{
 const p=new BrigadePresentation()
 const snapshot=(tick:number,x:number)=>{
  const s=createBrigade({count:9,seed:23,difficulty:'exam',officers:'people'})
  s.tick=tick
  s.sectors[0].game.columns=[{id:'one',side:'blue',x,y:2,troops:12}] as any
  s.convoys=[{id:1,side:'blue',from:0,to:1,amount:10,kind:'rear',elapsed:x,duration:10,route:[{x:0,y:0},{x:1,y:0}]}]
  return s
 }
 const a=snapshot(10,1),b=snapshot(20,3),c=snapshot(25,4)
 p.accept(a,0);p.accept(b,1000)
 const before=p.view(b,'blue',1500)
 p.accept(c,1500)
 const after=p.view(c,'blue',1500)
 const values=(state:typeof a)=>[state.sectors[0].game.columns[0].x,state.convoys[0].elapsed]
 t.diagnostic(JSON.stringify({before:values(before),after:values(after)}))
 assert.deepEqual(values(after),values(before))
 const sector=p.view(c,'blue',1500,0)
 assert.equal(sector.sectors[0].game.columns[0].x,2)
 assert.equal(sector.sectors.filter((s,i)=>s!==c.sectors[i]).length,1)
 assert.equal(sector.convoys,c.convoys)
 assert.deepEqual(values(c),[4,4])
 assert.equal(p.view(c,'blue',3000),c)
})

test('friendly markers continue between 50 ms steps without writing into the simulation',t=>{
 const scene=new GameScene() as any
 const game=initGameState('blue')
 game.columns=[{id:'one',side:'blue',x:1,y:2,troops:12},{id:'two',side:'red',x:1,y:4,troops:10}] as any
 const painted:number[]=[]
 Object.assign(scene,{gameState:game,isOffline:true,config:game.match,abort:new AbortController(),
  ctx:{app:{dpr:1}},renderCtx:{setTransform(){},clearRect(){},translate(){}},
  captureReplayFrameNow(){},mechanic:{id:'mechanic1',topBarH:108,updateHud(){},getWinner(){return null},
   update(){game.tick++;game.columns[0].x+=.05;game.time+=.05},
   render(_ctx:unknown,state:typeof game,_w:number,_h:number,options:any){
    assert.equal(state,game)
    assert.ok(!options?.columnPositions?.has('two'))
    painted.push(options?.columnPositions?.get('one')?.x??state.columns[0].x)
   }
  }
 })
 for(let i=0;i<31;i++)scene.update(1/30)
 const duplicates=painted.slice(3).filter((x,i)=>Math.abs(x-painted[i+2])<1e-8).length
 t.diagnostic(JSON.stringify({duplicates,ticks:game.tick}))
 assert.equal(game.tick,20)
 assert.equal(duplicates,0)
 assert.ok(Math.abs(game.columns[0].x-2)<1e-8)
})

test('no stale marker after correction, reset, change of side or district',()=>{
 const presentation=new BattlePresentation(),game=initGameState('red')
 game.columns=[{id:'one',side:'red',x:1,y:2,troops:12}] as any
 presentation.beforeStep(game,'red')
 game.columns[0].x=1.25
 assert.equal(presentation.positions(game,'red',.5)?.get('one')?.x,1.125)
 assert.equal(presentation.positions({...game},'red',.5),undefined)
 assert.equal(presentation.positions(game,'blue',.5),undefined)
 game.columns[0].x=7
 assert.equal(presentation.positions(game,'red',.5)?.size,0)
 presentation.reset()
 assert.equal(presentation.positions(game,'red',.5),undefined)
})
