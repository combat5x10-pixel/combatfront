import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {handleWorkshopRoom} from '../server/workshop-rooms'
import {registerWorkshopMap} from '../src/core/maps/catalog'
import {createMap,toMapDefinition} from '../src/core/maps/mapWorkshop'
import {mechanic1} from '../src/core/mechanics/mechanic1'
import {createGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot'
import {parseGameCheckpoint} from '../src/firebase/syncValidation'

test('two online peers share the same isolated room, recipe, bytes, scenario, ordered commands, checkpoints and outcome',async t=>{
  const sqlite=new DatabaseSync(':memory:')
  sqlite.exec(readFileSync('drizzle/0021_workshop_rooms.sql','utf8'))
  let queries=0
  const DB={prepare(sql:string){queries++;const stmt=sqlite.prepare(sql);return {bind(...v:any[]){return {
    first:async()=>stmt.get(...v),all:async()=>({results:stmt.all(...v)}),run:async()=>({meta:stmt.run(...v)})
  }}}}}
  const media=new Map<string,Blob>()
  const REPLAYS={async head(k:string){return media.has(k)},async get(k:string){const blob=media.get(k);return blob&&{body:blob.stream(),etag:'fixture',httpMetadata:{contentType:blob.type}}},async put(k:string,body:BodyInit,attrs:any){media.set(k,new Blob([await new Response(body).arrayBuffer()],{type:attrs.httpMetadata.contentType}))}}
  const key='a'.repeat(64),id='workshop-map-'+key,webp=new Blob(['fixture art'],{type:'image/webp'})
  media.set('workshop-art/v1/host/'+key,webp)
  const call=(uid:string,route:string,body?:unknown)=>handleWorkshopRoom(new Request('https://game.test/api/workshop-rooms/'+route,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+uid},body:body===undefined?undefined:JSON.stringify(body)}),{DB,REPLAYS},{identify:async s=>s})
  const ok=async(uid:string,route:string,body?:unknown)=>{const res=await call(uid,route,body);assert.equal(res.status,200,await res.clone().text());return res.json()}
  const recipe=createMap('hills',42);recipe.cells[65]={feature:'lake',overrides:{layers:{passable:false}}}
  const scenario={version:1,mapId:id,placements:[{side:'blue',cell:8,troops:10},{side:'red',cell:190,troops:8}],reserves:{blue:6,red:3},objective:'timed',timeLimitSeconds:3}
  const input={requestId:crypto.randomUUID(),mapId:id,mapRevision:3,recipe,name:'Hills',artKey:key,nickname:'Host',scenario}
  assert.equal((await call('third','create',{...input,requestId:crypto.randomUUID()})).status,404)
  const {code,room}=await ok('host','create',input)
  assert.equal((await ok('host','create',input)).code,code)
  assert.notEqual(room.config.mapId,id)
  assert.equal((await call('guest',code+'/art')).status,403)
  assert.deepEqual((await ok('guest',code+'/offer')).scenario,room.config.scenario)
  const byMapId=room.config.mapId+'/art'
  assert.equal((await call('guest',byMapId)).status,404)
  assert.equal((await call('third',byMapId)).status,404)
  const joined=await ok('guest',code+'/join',{nickname:'Guest'})
  assert.deepEqual(joined.config,room.config)
  assert.equal((await call('third',code+'/join',{nickname:'Third'})).status,409)
  const map=toMapDefinition(recipe,room.config.mapId,'immutable');registerWorkshopMap(map,undefined,true)
  assert.equal(map.cells[65].layers.passable,false)
  for(const uid of ['host','guest']){
    assert.equal(await (await call(uid,code+'/art')).text(),'fixture art')
    assert.equal(await (await call(uid,byMapId)).text(),'fixture art')
    assert.deepEqual((await ok(uid,code+'/recipe')).recipe,recipe)
  }
  const host=room.config.hostSide,side=host==='blue'?'red':'blue'
  const cmd={protocolRevision:2,side,sideSeq:1,issuedTick:0,timestamp:1,type:'deploy',payload:{fromX:8,fromY:0,toX:7,toY:0,percentage:50}}
  const move=await ok('guest',code+'/moves',cmd)
  assert.equal(await ok('guest',code+'/moves',cmd),move)
  assert.equal((await ok('host',code+'/moves?after=0')).length,1)
  assert.equal((await call('guest',code+'/moves',{...cmd,side:host})).status,400)
  const state=mechanic1.init(host,{match:room.config})
  const checkpoint={tick:0,state:createGameSnapshot(state),lastMoveKey:move,lastSideSeq:{blue:0,red:0},updatedAt:Date.now()}
  assert.ok(parseGameCheckpoint(checkpoint))
  assert.equal((await call('guest',code+'/checkpoint',checkpoint)).status,403)
  await ok('host',code+'/checkpoint',checkpoint)
  assert.deepEqual(parseGameCheckpoint(await ok('guest',code+'/checkpoint')),parseGameCheckpoint(checkpoint))
  const beforeRead=queries
  const unchanged=await call('guest',code+'/checkpoint?afterTick=0')
  assert.equal(queries-beforeRead,1,'membership and checkpoint are read in one database query')
  assert.equal(await unchanged.text(),'null','unchanged snapshots use a four-byte response')
  assert.equal(unchanged.headers.get('cache-control'),'private, no-store')
  assert.equal((await call('third',code+'/checkpoint?afterTick=0')).status,403)
  for(const cursor of ['-1','1.5','NaN','10000001'])assert.equal((await call('guest',code+'/checkpoint?afterTick='+cursor)).status,400)
  const advanced=structuredClone(checkpoint);advanced.tick=1;advanced.state.tick=1
  await ok('host',code+'/checkpoint',advanced)
  assert.deepEqual(parseGameCheckpoint(await ok('guest',code+'/checkpoint?afterTick=0')),parseGameCheckpoint(advanced))
  assert.deepEqual(parseGameCheckpoint(await ok('guest',code+'/checkpoint')),parseGameCheckpoint(advanced),'older clients still receive full state')
  t.diagnostic(`Unchanged checkpoint response: ${Buffer.byteLength(JSON.stringify(checkpoint))} bytes before, 4 bytes now; 2 database reads before, 1 now.`)
  const bad=structuredClone(checkpoint);bad.state.match.scenario!.reserves.red=8
  assert.equal((await call('host',code+'/checkpoint',bad)).status,400)
  assert.equal((await call('guest',code+'/finish',{winner:side,reason:'time-limit',tick:60})).status,403)
  await ok('host',code+'/finish',{winner:'blue',reason:'time-limit',tick:60})
  assert.equal((await ok('guest',code)).result.reason,'time-limit')
  // A corrected terrain is shared as a single immutable texture + authored
  // drawing, with subsequent gameplay edits kept separate from the picture.
  const repaired={...recipe,projection:'orthographic',projectArtEdits:{65:{label:'Озеро',layers:{passable:false}}}}
  assert.equal((await call('host','create',{...input,requestId:crypto.randomUUID(),recipe:{...repaired,projectArtEdits:{201:{label:'outside'}}}})).status,400)
  const fixed=await ok('host','create',{...input,requestId:crypto.randomUUID(),recipe:repaired})
  assert.notEqual(fixed.room.config.mapId,room.config.mapId)
  await ok('guest',fixed.code+'/join',{nickname:'Guest'})
  for(const uid of ['host','guest']){
    assert.deepEqual((await ok(uid,fixed.code+'/recipe')).recipe,repaired)
    assert.equal(await (await call(uid,fixed.code+'/art')).text(),'fixture art')
  }
  sqlite.close()
})
