import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateMapArtTime, mapArtTimingHistory, recordMapArtTiming } from '../src/game/mapArtTiming'
import type { MapArtProgress } from '../src/game/mapArt'

const start=100_000
const drawing:MapArtProgress & {providerState:'drawing';providerCheckedAt:number}={
  stage:'rendering',startedAt:start,providerState:'drawing',providerCheckedAt:start,
}
test('first map distinguishes queue, provider confirmations, and the general processing guideline',()=>{
  assert.equal(estimateMapArtTime({...drawing,providerState:'queued'},start).value,'В очереди')
  assert.equal(estimateMapArtTime({...drawing,providerCheckedAt:undefined},start).value,'Ожидаем ответ')
  assert.equal(estimateMapArtTime(drawing,start+5000).value,'До 120 с')
  assert.equal(estimateMapArtTime({...drawing,providerCheckedAt:start+65000},start+65000).value,'До 60 с')
  const later=start+190000
  assert.equal(estimateMapArtTime({...drawing,providerCheckedAt:later},later).value,'Дольше ориентира')
  assert.equal(estimateMapArtTime({...drawing,lastContactAt:later},later).value,'Ожидаем ответ')
  assert.equal(estimateMapArtTime({...drawing,stage:'reconnecting',timingSamples:[5000,15000,20000]},later).value,'Связь прервана')
})
test('enough comparable measurements yield a rounded remaining range until the observed interval is exceeded',()=>{
  const progress={...drawing,timingSamples:[300_000,120_000,210_000]}
  assert.equal(estimateMapArtTime(progress,start).value,'2–5 мин')
  const now=start+65_000
  assert.equal(estimateMapArtTime({...progress,providerCheckedAt:now},now).value,'До 4 мин')
  assert.match(estimateMapArtTime({...progress,providerCheckedAt:now},now).detail,/\(3\)/)
  assert.equal(estimateMapArtTime({...progress,providerCheckedAt:start+300_000},start+300_000).value,'Дольше обычного')
  assert.equal(estimateMapArtTime({...progress,timingSamples:[NaN,0,45_000]},start).value,'До 2 мин')
})
test('transfer estimates depend on a live measured throughput, cover missing lengths and completion',()=>{
  const progress:MapArtProgress & {downloadStartedAt:number}={stage:'downloading',startedAt:start,
    downloadStartedAt:start,receivedBytes:2_000_000,totalBytes:10_000_000,lastContactAt:start+5000}
  assert.equal(estimateMapArtTime(progress,start+5200).value,'Около 20 с')
  assert.equal(estimateMapArtTime(progress,start+20000).value,'Получаем файл')
  assert.match(estimateMapArtTime({...progress,totalBytes:undefined},start+5000).detail,/без общего размера/)
  assert.equal(estimateMapArtTime({...progress,receivedBytes:10_000_000},start+5000).value,'Проверяем файл')
  assert.equal(estimateMapArtTime({...drawing,stage:'saving'},start).value,'Карта нарисована')
})
test('history is owner and profile scoped; opening a finished map again does not bias timing',t=>{
  const values=new Map<string,string>(),initial=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),
  }})
  t.after(()=>initial?Object.defineProperty(globalThis,'localStorage',initial):Reflect.deleteProperty(globalThis,'localStorage'))
  const final=(duration:number,profile='flare-2.6-high-1024x2048-v181-refined-v1')=>new Response(null,{headers:{
    'x-map-art-timing-profile':profile,'x-map-art-duration-ms':String(duration),
  }})
  const key='a'.repeat(64)
  recordMapArtTiming('alice',key,final(95000));recordMapArtTiming('alice',key,final(120_000))
  recordMapArtTiming('alice','d'.repeat(64),final(45000,'flare-2.6-high-1024x2048-art-v2'))
  recordMapArtTiming('alice','e'.repeat(64),final(57000,'sunburst-2.6-high-1024x2048-spatial-v1'))
  recordMapArtTiming('alice','b'.repeat(64),final(350_000,'legacy'));recordMapArtTiming('alice','c'.repeat(64),final(-100))
  assert.deepEqual(mapArtTimingHistory('alice'),[95000])
  assert.deepEqual(mapArtTimingHistory('bob'),[])
  for(let i=0;i<20;i++)recordMapArtTiming('alice',i.toString(16).padStart(64,'0'),final(90_000+i))
  assert.deepEqual(mapArtTimingHistory('alice'),Array.from({length:16},(_,i)=>90_004+i))
})
