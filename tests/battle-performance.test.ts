import assert from 'node:assert/strict'
import test from 'node:test'
import {mountBattlePerformancePanel} from '../src/ui/battlePerformancePanel'
import * as meter from '../src/game/battlePerformance'

function browser(t:any) {
  let now = 0, writes = 0
  const values = new Map<string,string>()
  const viewport = Object.assign(new EventTarget(),{innerWidth:390,innerHeight:844,devicePixelRatio:3})
  const page = Object.assign(new EventTarget(),{hidden:false,querySelector:()=>({src:'https://test.invalid/assets/entry-sample.js'})})
  const canvas = Object.assign(new EventTarget(),{width:780,height:1688}) as unknown as HTMLCanvasElement
  const scene = new AbortController()
  for (const [key,value] of Object.entries({window:viewport,document:page,localStorage:{
    getItem:(key:string)=>values.get(key)??null, setItem:(key:string,value:string)=>{writes++; values.set(key,value)}
  }})) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):Reflect.deleteProperty(globalThis,key))
  }
  t.mock.method(performance,'now',()=>now)
  t.after(()=>meter.cancelBattleMeasurement())
  const frame=(at:number,mode='Комбат')=>{now=at;meter.recordBattleFrame?.(mode,canvas,scene.signal)}
  const input=(at:number)=>{now=at;canvas.dispatchEvent(new Event('pointerdown'))}
  return {page,viewport,scene,frame,input,writes:()=>writes}
}

test('an opt-in sample measures actual rendered frame intervals and all field inputs before their next frame', t=>{
  const f=browser(t)
  assert.equal(meter.recordBattleFrame,undefined)
  meter.armBattleMeasurement('Телефон А'); f.frame(100)
  f.input(105); f.input(106); f.frame(110)
  for(let i=2;i<=3000;i++) f.frame(100+i*10)
  const data=meter.performanceStatus()
  assert.equal(data.phase,'off');assert.equal(meter.recordBattleFrame,undefined)
  assert.deepEqual(data.result?.frames,{count:3000,p50:10,p95:10})
  assert.deepEqual(data.result?.inputs,{count:2,p50:4,p95:5})
  assert.equal(data.result?.durationMs,30000);assert.equal(data.result?.device,'Телефон А')
  assert.match(data.result!.build,/entry-sample\.js/)
  const writes=f.writes();f.viewport.dispatchEvent(new Event('pagehide'));f.scene.abort();assert.equal(f.writes(),writes)
})

test('hiding, navigation, resize and changing battle view interrupt once and preserve the last completed sample', t=>{
  const f=browser(t)
  meter.armBattleMeasurement('Контроль');f.frame(0);f.frame(30000)
  const completed=meter.performanceStatus().result
  assert.equal(completed?.inputs,null)
  for(const end of [()=>{f.page.hidden=true;f.page.dispatchEvent(new Event('visibilitychange'));f.page.hidden=false},
    ()=>f.viewport.dispatchEvent(new Event('resize')),()=>f.frame(150,'Комбриг · фронт'),()=>f.scene.abort()]){
    meter.armBattleMeasurement('Другой');f.frame(50);end()
    assert.equal(meter.recordBattleFrame,undefined)
    assert.strictEqual(meter.performanceStatus().result,completed)
  }
})

test('cancelled arming and hidden loading screens register no measurements', t=>{
  const f=browser(t);meter.armBattleMeasurement('');f.page.hidden=true;f.frame(0)
  assert.equal(meter.performanceStatus().phase,'armed');assert.equal(f.writes(),0)
  meter.cancelBattleMeasurement();assert.equal(meter.recordBattleFrame,undefined)
  assert.equal(meter.interruptBattleMeasurement,undefined)
})

test('profile measurement panel mounts frame, network and export controls together',t=>{
  const elements=new Map<string,any>(),controller=new AbortController()
  const host={innerHTML:'',querySelector(selector:string){
    const attribute=selector.slice(1,-1)
    if(!this.innerHTML.includes(attribute))return null
    if(!elements.has(selector))elements.set(selector,Object.assign(new EventTarget(),{textContent:'',hidden:false,value:''}))
    return elements.get(selector)
  }}
  t.after(()=>controller.abort())
  mountBattlePerformancePanel(host as unknown as HTMLElement,controller.signal)
  assert.ok(elements.get('[data-network]').textContent.includes('Сеть'))
  assert.ok(elements.has('[data-export]'))
})
