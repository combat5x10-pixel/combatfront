import test from 'node:test'
import assert from 'node:assert/strict'
import {renderGameState,releaseBattlefieldLayers} from '../src/core/mechanics/mechanic1/render'
import {createBrigade} from '../src/game/brigade/model'

test('visiting nine live districts retains only three background pairs and releases them on exit',()=>{
 const old={document:globalThis.document,Image:globalThis.Image}
 const surfaces:Array<{width:number;height:number}>=[]
 const context=()=>new Proxy({getTransform:()=>({a:1}),measureText:()=>({width:25}),createLinearGradient:()=>({addColorStop(){}})}, {
  get:(target,key)=>key in target?(target as any)[key]:(()=>{}),set:(target,key,value)=>{(target as any)[key]=value;return true},
 }) as unknown as CanvasRenderingContext2D
 class FakeImage {naturalWidth=0;naturalHeight=0;src='';decoding=''}
 Object.assign(globalThis,{Image:FakeImage,document:{createElement(){const c={width:0,height:0,getContext:()=>context()};surfaces.push(c);return c}}})
 try{
  const states=createBrigade({count:9,seed:42,difficulty:'basic',officers:'ai'}).sectors.map(s=>s.game)
  for(const state of states)renderGameState(context(),state,540,1080)
  assert.equal(surfaces.filter(c=>c.width*c.height>0).length,6)
  const count=surfaces.length
  renderGameState(context(),states[8],540,1080)
  assert.equal(surfaces.length,count,'current district reuses its raster surfaces')
  // Replay frames and hydrated network states have fresh object identities.
  for(let i=0;i<120;i++)renderGameState(context(),{...states[8],time:i/60},540,1080,{revealAll:true})
  assert.equal(surfaces.length,count,'replacement frames must reuse map raster surfaces')
  assert.equal(states[8].match.terrainRules,2,'full replay view must not change authoritative rules')
  renderGameState(context(),states[0],540,1080)
  assert.equal(surfaces.filter(c=>c.width*c.height>0).length,6,'evicted districts redraw within the same memory bound')
  releaseBattlefieldLayers();assert.equal(surfaces.filter(c=>c.width*c.height>0).length,0)
 }finally{releaseBattlefieldLayers();Object.assign(globalThis,old)}
})
