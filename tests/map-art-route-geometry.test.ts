import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {naturalRoutePoints} from '../shared/map-art-route-geometry.mjs'
import {routeCorridor} from '../server/map-art-geography.mjs'
import {buildMapArtComposition} from '../src/ui/mapArtComposition'

type Point=[number,number]
const metric=(p:number[]):Point=>[p[0]*5000,p[1]*10000]
const gap=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function lineDistance(p:Point,line:Point[]){
  return Math.min(...line.slice(1).map((b,i)=>{
    const a=line[i],dx=b[0]-a[0],dy=b[1]-a[1],span=dx*dx+dy*dy
    const t=span?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/span)):0
    return gap(p,[a[0]+dx*t,a[1]+dy*t])
  }))
}
function samples(line:Point[]){
  return line.slice(1).flatMap((b,i)=>{
    const a=line[i],count=Math.ceil(gap(a,b)/35)
    return Array.from({length:count+1},(_,j)=>[a[0]+(b[0]-a[0])*j/count,a[1]+(b[1]-a[1])*j/count] as Point)
  })
}
const stair={id:'brush-stair',kind:'road',points:[[.1,.1],[.2,.1],[.2,.15],[.3,.15],[.3,.2],[.4,.2],[.4,.25]] as Point[]}

test('500 metre brush stairs become a macro alignment instead of rounded grid steps',()=>{
  const result=naturalRoutePoints(stair),source=stair.points.map(metric),actual=result.map(metric)
  assert.deepEqual(result[0],stair.points[0]);assert.deepEqual(result.at(-1),stair.points.at(-1))
  assert.ok(result.length<=5,'A repeated staircase must become one compact geographic alignment')
  for(let i=1;i<actual.length;i++){
    const dx=Math.abs(actual[i][0]-actual[i-1][0]),dy=Math.abs(actual[i][1]-actual[i-1][1])
    assert.ok(dx>75&&dy>75,'No surviving horizontal/vertical 500 metre stair legs')
  }
  for(const p of samples(actual))assert.ok(lineDistance(p,source)<=375.5)
  for(const p of samples(source))assert.ok(lineDistance(p,actual)<=375.5)
})

test('macro stair removal cannot introduce a crossing through an authored barrier',()=>{
  const region={kind:'cliff-barrier',bounds:[.21,.16,.24,.18]}
  const result=naturalRoutePoints(stair,[region]).map(metric)
  assert.ok(samples(result).every(([x,y])=>!(x>1050&&x<1200&&y>1600&&y<1800)),'The diagonal shortcut must be rejected where it cuts the barrier')
  const route={id:'real-detour',kind:'road',points:[[.1,.1],[.1,.5],[.7,.5],[.7,.1]] as Point[]}
  const around=naturalRoutePoints(route,[{kind:'lake',bounds:[.2,.2,.6,.4]}]).map(metric)
  assert.ok(lineDistance([2000,5000],around)<150,'The bottom of a real U-shaped bypass must survive')
  assert.ok(samples(around).every(([x,y])=>!(x>1000&&x<3000&&y>2000&&y<4000)))
})

test('footpaths and cliff chains do not receive vehicle brush-stair shortcuts',()=>{
  for(const kind of['footpath','cliff-barrier']){
    const route={...stair,kind},actual=naturalRoutePoints(route).map(metric),source=route.points.map(metric)
    for(const p of samples(actual))assert.ok(lineDistance(p,source)<=150.5)
    assert.ok(actual.length>5,'The explicit narrow passage/barrier chain retains its course')
  }
})

test('historical composition guide and bounded corridor utility keep identical canonical geometry and shared endpoints',()=>{
  const raw=readFileSync('qa/map-edit/owner-composition-description.json','utf8'),source=JSON.parse(raw)
  const before=JSON.stringify(source),scene=buildMapArtComposition(raw)
  assert.equal(scene.routes.length,14)
  for(const original of source.spatialAnchors.routes){
    const canonical=naturalRoutePoints(original,source.spatialAnchors.regions)
    const visible=scene.routes.find(r=>r.id===original.id)!.points
    assert.deepEqual(visible,canonical.map(metric),'The historical guide and corridor utility remain consistent; neither controls restored v181 generation')
    const saved=routeCorridor(original,source.spatialAnchors.regions).corridor.waypointsPercent
    assert.deepEqual(saved,canonical.map(p=>p.map(v=>Math.round(v*10000)/100)))
    assert.deepEqual(canonical[0],original.points[0]);assert.deepEqual(canonical.at(-1),original.points.at(-1))
  }
  assert.equal(JSON.stringify(source),before)
  const northEast=scene.routes.find(r=>r.id==='route-4')!.points
  assert.ok(northEast.length<=6,'The actual northeastern brush stair chain is removed')
  assert.ok(northEast.some((p,i)=>i&&Math.abs(p[0]-northEast[i-1][0])>500&&Math.abs(p[1]-northEast[i-1][1])>500),'The stairs become a broad diagonal approach')
})

test('historical bounded corridor utility retains genuine detours and metre scaling',()=>{
  const make=(points:number[][])=>routeCorridor({id:'detour',kind:'road',points}).corridor
  const route=make([[.05,.1],[.05,.2],[.05,.3],[.3,.3],[.3,.5],[.3,.7]])
  assert.deepEqual(route.waypointsPercent[0],[5,10])
  assert.deepEqual(route.waypointsPercent.at(-1),[30,70])
  for(const target of[[5,30],[30,30]])assert.ok(route.waypointsPercent.some(([x,y]:number[])=>Math.hypot((x-target[0])*50,(y-target[1])*100)<150),'A genuine detour retains both turns')
  assert.ok(Math.max(...make([[.1,.1],[.5,.11],[.9,.1]]).waypointsPercent.map((p:number[])=>(p[1]-10)*100))>=75)
  assert.ok(Math.max(...make([[.1,.1],[.12,.5],[.1,.9]]).waypointsPercent.map((p:number[])=>(p[0]-10)*50))>=75)
})
