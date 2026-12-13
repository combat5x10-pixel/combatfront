import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildMapArtComposition,compositionRoutePoints,drawMapArtComposition,mapArtCompositionSvg} from '../src/ui/mapArtComposition'
import {naturalRoutePoints} from '../shared/map-art-route-geometry.mjs'

type Point=[number,number]
const ownerText=readFileSync('qa/map-edit/owner-composition-description.json','utf8')
const owner=JSON.parse(ownerText)
const scene=buildMapArtComposition(ownerText)
const physical=(p:number[]):Point=>[p[0]*5000,p[1]*10000]
const gap=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function distanceToSegment(p:Point,a:Point,b:Point){
  const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy
  const t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0
  return gap(p,[a[0]+t*dx,a[1]+t*dy])
}
function distanceToLine(p:Point,line:Point[]){return Math.min(...line.slice(1).map((b,i)=>distanceToSegment(p,line[i],b)))}
function polygonMeasures(points:Point[]){
  let twiceArea=0,x=0,y=0
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length],cross=a[0]*b[1]-b[0]*a[1]
    twiceArea+=cross;x+=(a[0]+b[0])*cross;y+=(a[1]+b[1])*cross
  }
  return{area:twiceArea/2,center:[x/(3*twiceArea),y/(3*twiceArea)] as Point}
}
function areaMeasures(outlines:Point[][]){
  const measures=outlines.map(polygonMeasures),area=measures.reduce((sum,m)=>sum+m.area,0)
  return{area,center:[0,1].map(axis=>measures.reduce((sum,m)=>sum+m.center[axis]*m.area,0)/area) as Point}
}
function contains(outlines:Point[][],[x,y]:Point){
  let within=false
  for(const points of outlines)for(let i=0,j=points.length-1;i<points.length;j=i++){
    const a=points[i],b=points[j]
    if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])within=!within
  }
  return within
}

test('actual owner composition retains every region and route in the authored portrait frame',()=>{
  const all=[...scene.areas,...scene.ridges].filter(r=>!r.id.startsWith('cover-'))
  assert.deepEqual(all.map(r=>r.id).sort(),owner.spatialAnchors.regions.map((r:any)=>r.id).sort())
  assert.deepEqual(scene.routes.map(r=>[r.id,r.kind]),owner.spatialAnchors.routes.map((r:any)=>[r.id,r.kind]))
  assert.equal(scene.routes.length,14)
  const lake=(id:string)=>areaMeasures(scene.areas.find(a=>a.id===id)!.outlines).center
  const west=lake('lake-1'),east=lake('lake-2')
  assert.ok(west[0]<2500&&east[0]>3000,'The water pair stays west/east of the central passage')
  assert.ok(Math.abs(west[1]-5250)<150&&Math.abs(east[1]-5250)<150,'Both waters stay in the original horizontal band')
  for(const ridge of scene.ridges){
    assert.ok(ridge.points.every(p=>p[1]>5750&&p[1]<6750),'Natural cliff outline stays within its 250 m boundary allowance')
    assert.ok(Math.abs(ridge.points.reduce((sum,p)=>sum+p[1],0)/ridge.points.length-6250)<150,'Cliff centre remains anchored')
  }
  const highland=scene.areas.find(a=>a.id==='elevated-landmass-1')!
  assert.ok(contains(highland.outlines,[2500,8250]),'The authored southern highland must not disappear')
  assert.ok(!contains(highland.outlines,[2500,4000]),'The highland must not move to the centre/north')
  const pass=scene.routes.find(r=>r.kind==='footpath')!
  assert.ok(pass.points.every(p=>p[0]>2500&&p[0]<3000),'The narrow dry passage remains between both barriers')
})

test('composition footprint centres and sizes remain within the bounded placement policy',()=>{
  for(const region of owner.spatialAnchors.regions){
    const area=scene.areas.find(a=>a.id===region.id)
    if(!area)continue // Cliff marks encode rims, not the entire rocky land area.
    const actual=areaMeasures(area.outlines)
    assert.ok(gap(actual.center,physical(region.center))<=150,`${region.id} centre drifted outside 150 m`)
    for(const axis of[0,1]){
      const coordinates=area.outlines.flat().map(p=>p[axis]),span=Math.max(...coordinates)-Math.min(...coordinates),authored=(region.bounds[axis+2]-region.bounds[axis])*(axis?10000:5000)
      assert.ok(span>=authored*.7&&span<=authored*1.3,`${region.id} footprint span must retain 70–130% of its authored scale`)
    }
    assert.ok(area.outlines.flat().every(([x,y])=>x>=0&&x<=5000&&y>=0&&y<=10000))
  }
})

test('complete route geometry uses the shared canonical corridors, preserving junctions and frame exits',()=>{
  for(const line of scene.routes){
    const route=owner.spatialAnchors.routes.find((r:any)=>r.id===line.id),original=route.points.map(physical)
    assert.deepEqual(line.points,naturalRoutePoints(route,owner.spatialAnchors.regions).map(physical),'Guide and server use the same canonical route geometry')
    assert.deepEqual(line.points[0],original[0])
    assert.deepEqual(line.points.at(-1),original.at(-1))
    const brushAllowance=['road','dirt-road','highway'].includes(line.kind)?375:125
    for(let i=1;i<line.points.length;i++)for(let step=0;step<=20;step++){
      const a=line.points[i-1],b=line.points[i],t=step/20,p:Point=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
      assert.ok(distanceToLine(p,original)<=brushAllowance,`${line.id} escaped even its bounded brush realignment`)
    }
  }
  const roads=scene.routes.filter(r=>r.kind==='road')
  const southwest=roads.find(r=>r.id==='route-10')!,southeast=roads.find(r=>r.id==='route-14')!
  assert.deepEqual(southwest.points.at(-1),[250,10000])
  assert.deepEqual(southeast.points.at(-1),[4750,10000])
  for(const line of scene.routes)for(const other of scene.routes){
    const original=owner.spatialAnchors.routes.find((r:any)=>r.id===line.id).points
    const otherOriginal=owner.spatialAnchors.routes.find((r:any)=>r.id===other.id).points
    for(const i of[0,original.length-1])for(const j of[0,otherOriginal.length-1]){
      if(JSON.stringify(original[i])!==JSON.stringify(otherOriginal[j]))continue
      assert.deepEqual(i===0?line.points[0]:line.points.at(-1),j===0?other.points[0]:other.points.at(-1),'A shared junction must have one position')
    }
  }
  const elbow={id:'wide-elbow',kind:'road',points:[[.1,.1],[.1,.8],[.9,.8]] as Point[]}
  const original=elbow.points.map(physical)
  assert.ok(compositionRoutePoints(elbow).every(p=>distanceToLine(p,original)<=125),'Long L routes cannot get rounded hundreds of metres across terrain')
})

test('lake silhouettes and cliff profiles change at landform scale instead of repeating twin rectangular strips',()=>{
  const lakes=scene.areas.filter(a=>a.kind==='lake')
  for(const lake of lakes){
    const points=lake.outlines.flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),boxArea=(Math.max(...xs)-Math.min(...xs))*(Math.max(...ys)-Math.min(...ys))
    assert.ok(areaMeasures(lake.outlines).area/boxArea<.85,'The lake must have a whole organic silhouette, not a wobbly rectangle')
  }
  const silhouette=(points:Point[])=>{const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),w=Math.min(...xs),n=Math.min(...ys),width=Math.max(...xs)-w,height=Math.max(...ys)-n;return points.map(p=>[(p[0]-w)/width,(p[1]-n)/height] as Point)}
  const [firstLake,secondLake]=lakes.map(lake=>silhouette(lake.outlines[0]))
  assert.ok(firstLake.reduce((sum,p,i)=>sum+gap(p,secondLake[i]),0)/firstLake.length>.08,'Independent lakes must differ in whole silhouette after removing size and position')
  const profile=(points:Point[])=>{const ys=points.map(p=>p[1]),low=Math.min(...ys),high=Math.max(...ys);return ys.map(y=>(y-low)/(high-low))}
  const [west,east]=scene.ridges.map(r=>profile(r.points))
  assert.ok(west.reduce((sum,y,i)=>sum+Math.abs(y-east[i]),0)/west.length>.15,'Adjacent IDs must produce substantially different normalized cliff profiles')
  for(const ridge of scene.ridges){const ys=ridge.points.map(p=>p[1]);assert.ok(Math.max(...ys)-Math.min(...ys)>=330,'Cliff asymmetry must be hundreds of metres, not 65 m jitter')}
  assert.ok(scene.routes.filter(r=>r.kind==='road').every(r=>r.widthMetres===8))
  assert.equal(scene.routes.find(r=>r.kind==='footpath')!.widthMetres,2)
  assert.ok(scene.routes.filter(r=>r.kind==='railway').every(r=>r.widthMetres===4))
})

test('a bent river follows its connected authored course instead of filling its bounding rectangle',()=>{
  const input={spatialAnchors:{regions:[{id:'river-1',kind:'river',bounds:[.1,.1,.4,.3],center:[.2,.2]}],routes:[]},
    corridors:[{kind:'river',networks:[{through:'B3–D3, B4, B5, B6'}]}]}
  const river=buildMapArtComposition(input).areas[0]
  assert.ok(contains(river.outlines,[750,1250]))
  assert.ok(contains(river.outlines,[1750,1250]))
  assert.ok(contains(river.outlines,[750,2750]))
  assert.ok(!contains(river.outlines,[1750,2750]),'The empty inside corner remains dry')
  assert.equal(river.outlines.length,1,'Connected cells become a single continuous water area')
})

test('L-shaped cliff follows both connected arms and retains its open inside corner',()=>{
  const input={spatialAnchors:{regions:[{id:'cliff-l',kind:'cliff-barrier',bounds:[.1,.1,.4,.3],center:[.2,.2]}],routes:[]},
    places:[{kind:'cliff',areas:['B3–D3, B4, B5, B6']}]}
  const result=buildMapArtComposition(input),rim=result.ridges[0]
  assert.equal(result.ridges.length,1,'One continuous L-shaped rim, not a bounding-box major axis')
  assert.equal(result.areas.length,0,'A thin cliff chain remains a narrow location mark')
  assert.ok(distanceToLine([1750,1250],rim.points)<100,'The east arm survives')
  assert.ok(distanceToLine([750,2750],rim.points)<100,'The south arm survives')
  assert.ok(distanceToLine([1750,2750],rim.points)>750,'The open inside corner remains outside the barrier')
  const tips=[rim.points[0],rim.points.at(-1)!].sort((a,b)=>a[0]-b[0])
  assert.deepEqual(tips,[[750,3000],[2000,1250]],'Both tips preserve the reach of the authored barrier')
})

test('a branching cliff preserves all arms without filling unrelated corners',()=>{
  const input={spatialAnchors:{regions:[{id:'cliff-t',kind:'cliff-barrier',bounds:[.1,.1,.4,.3],center:[.25,.2]}],routes:[]},
    places:[{kind:'cliff',areas:['B3–D3, C4, C5, C6']}]}
  const result=buildMapArtComposition(input),barrier=result.areas[0]
  assert.equal(result.ridges.length,0,'A branching barrier cannot be reduced to one polyline')
  assert.equal(result.areas.length,1)
  for(const p of[[750,1250],[1750,1250],[1250,2750]] as Point[])assert.ok(contains(barrier.outlines,p),'Every arm stays occupied')
  for(const p of[[750,2750],[1750,2750]] as Point[])assert.ok(!contains(barrier.outlines,p),'Outside corners stay open')
})

test('disconnected lakes inside overlapping bounds keep separate authored footprints',()=>{
  const input={spatialAnchors:{regions:[
    {id:'outer-lake',kind:'lake',bounds:[.1,.1,.8,.45],center:[.45,.275]},
    {id:'inner-lake',kind:'lake',bounds:[.4,.25,.5,.3],center:[.45,.275]},
  ],routes:[]},places:[{kind:'lake',areas:['B3–H3, B4, H4, B5, H5, B6, H6, B7, H7, B8, H8, B9–H9','E6']}]}
  const result=buildMapArtComposition(input),outer=result.areas.find(a=>a.id==='outer-lake')!,inner=result.areas.find(a=>a.id==='inner-lake')!
  assert.ok(contains(outer.outlines,[750,1250]))
  assert.ok(!contains(outer.outlines,[2250,2750]),'The outer region must not absorb a disconnected lake inside its bounding box')
  assert.ok(contains(inner.outlines,[2250,2750]))
  assert.ok(!contains(inner.outlines,[750,1250]),'The inner region must not duplicate the surrounding water component')
})

test('sparse reference has continuous region swatches and no cell raster, building stamps or directional shading',()=>{
  const calls:string[]=[],context:any={canvas:{width:500,height:1000}}
  for(const method of['save','restore','fillRect','scale','beginPath','moveTo','lineTo','closePath','fill','stroke'])context[method]=()=>calls.push(method)
  drawMapArtComposition(context,ownerText)
  assert.equal(calls.filter(c=>c==='fillRect').length,1,'Only one flat background fill; no cell painting')
  assert.equal(calls.filter(c=>c==='fill').length,scene.areas.length)
  assert.equal(calls.filter(c=>c==='stroke').length,scene.routes.length+scene.ridges.length)
  assert.ok(scene.ridges.every(r=>r.widthMetres<100),'Cliffs are location marks, not broad parallel painted walls')
  const svg=mapArtCompositionSvg(scene)
  assert.match(svg,/viewBox="0 0 5000 10000"/)
  assert.doesNotMatch(svg,/<(?:text|image|pattern|filter|linearGradient|radialGradient)\b/)
  assert.equal(scene.areas.filter(a=>a.id==='elevated-landmass-1')[0].outlines.length,1,'The broad mountain is a region, not repeated cell bumps')
})
