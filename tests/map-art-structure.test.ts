import assert from 'node:assert/strict'
import test from 'node:test'
import {applyTool,createMap,setTileOverrides} from '../src/core/maps/mapWorkshop'
import {createMapArtStructure,mapArtGuidePoint,mapArtSourcePoint,mapArtRouteWidth,mapArtStructurePixels} from '../src/ui/mapArtStructure'

const all=Array.from({length:200},(_,i)=>i)

test('a continuous ground region has no cell borders or repeated material tiles',()=>{
  const map=setTileOverrides(createMap('steppe',25),all,{elevationM:100})
  const image=mapArtStructurePixels(createMapArtStructure(map),200,400)
  const colors=new Set<string>()
  for(let i=0;i<image.length;i+=4)colors.add(String(image.slice(i,i+4)))
  assert.equal(colors.size,1,'a uniform landscape must not expose the 10×20 sampling lattice')
})

test('contiguous settlement samples produce one smooth occupied footprint without building stamps',()=>{
  let map=setTileOverrides(createMap('steppe',25),all,{elevationM:100})
  const cells=Array.from({length:3},(_,dy)=>Array.from({length:5},(_,dx)=>(dy+3)*10+dx+2)).flat()
  map=applyTool(map,'village',cells)
  const structure=createMapArtStructure(map)
  assert.equal(structure.footprints.length,1)
  assert.equal(structure.footprints[0].kind,'settlement')
  assert.deepEqual([...structure.footprints[0].cells].sort((a,b)=>a-b),cells)
  const image=mapArtStructurePixels(structure,200,400)
  const row=90,occupied=new Set<string>()
  // Span the centres AND former inter-cell boundaries inside the village.
  for(let x=65;x<112;x++)occupied.add(String(image.slice((row*200+x)*4,(row*200+x)*4+3)))
  assert.equal(occupied.size,1,'adjacent settlement cells must not be repeated independent roof clusters')
  assert.notDeepEqual(image.slice((row*200+20)*4,(row*200+20)*4+3),image.slice((row*200+90)*4,(row*200+90)*4+3))
})

test('the two bypasses stay separate and the central pass stays a narrower connected footpath',()=>{
  let map=createMap('plateau',76)
  map=applyTool(map,'cliff',[111,112,113,114,116,117,118])
  const bypasses=Array.from({length:20},(_,row)=>[row*10,row*10+9]).flat()
  const passage=Array.from({length:9},(_,row)=>(row+7)*10+5)
  map=applyTool(map,'road',bypasses)
  map=applyTool(map,'footpath',passage)
  const before=JSON.stringify(map),structure=createMapArtStructure(map)
  const roads=structure.routes.filter(r=>r.kind==='road'),paths=structure.routes.filter(r=>r.kind==='footpath')
  assert.equal(roads.length,2)
  assert.equal(paths.length,1)
  assert.deepEqual(roads.map(r=>r.sourcePoints[0].x).sort((a,b)=>a-b),[.5,9.5])
  for(const road of roads){
    assert.ok(new Set(road.points.map(p=>p.x)).size>4,'a schematic full-height side road is not a ruler-straight photographic command')
    assert.equal(Math.min(...road.points.map(p=>p.y)),0)
    assert.equal(Math.max(...road.points.map(p=>p.y)),20)
  }
  assert.ok(paths[0].sourcePoints.every(p=>p.x===5.5))
  assert.ok(Math.max(...paths[0].points.map(p=>p.x))-Math.min(...paths[0].points.map(p=>p.x))>.3,'the pass alignment follows the same broad terrain deformation')
  assert.equal(Math.min(...paths[0].sourcePoints.map(p=>p.y)),7.5)
  assert.equal(Math.max(...paths[0].sourcePoints.map(p=>p.y)),15.5)
  assert.ok(mapArtRouteWidth('footpath')<mapArtRouteWidth('road')/2)
  assert.equal(JSON.stringify(map),before)
})

test('staircase routes are relaxed within their corridor while branch junctions remain shared',()=>{
  const road=[21,22,23,33,43,44,45,55,65,75,85]
  const branch=[46,47]
  const map=applyTool(createMap('steppe',19),'road',[...road,...branch])
  const {routes}=createMapArtStructure(map)
  const junction=mapArtGuidePoint({x:5.5,y:4.5},map.seed)
  assert.equal(routes.length,3)
  assert.equal(routes.filter(r=>[r.points[0],r.points.at(-1)].some(p=>p?.x===junction.x&&p.y===junction.y)).length,3)
  assert.ok(routes.some(r=>r.points.some(p=>Math.abs(p.x%1-.5)>.01||Math.abs(p.y%1-.5)>.01)),'turns are naturalized instead of traced as square brush steps')
  for(const route of routes)for(const p of route.points){
    const source=mapArtSourcePoint(p,map.seed)
    const nearest=Math.min(...[...road,...branch].map(i=>Math.hypot(source.x-(i%10+.5),source.y-(Math.floor(i/10)+.5))))
    assert.ok(nearest<=.301,'route corners stay in their logical corridor before coherent geographic deformation')
  }
})


test('the continuous guide deformation keeps topology and frame contacts while removing mirror symmetry',()=>{
  for(const seed of[0,19,76,20261123]){
    for(let y=0;y<=20;y+=.5)for(let x=0;x<=10;x+=.5){
      const point={x,y},warped=mapArtGuidePoint(point,seed),back=mapArtSourcePoint(warped,seed)
      assert.ok(Math.hypot(back.x-x,back.y-y)<.002,'land and routes share one invertible coordinate transform')
      assert.ok(warped.x>=-.00001&&warped.x<=10.00001&&warped.y>=-.00001&&warped.y<=20.00001)
      if(!x||x===10)assert.ok(Math.abs(warped.x-x)<.00001)
      if(!y||y===20)assert.ok(Math.abs(warped.y-y)<.00001)
      const a=mapArtGuidePoint({x:x+.001,y},seed),b=mapArtGuidePoint({x,y:y+.001},seed)
      const determinant=(a.x-warped.x)*(b.y-warped.y)-(a.y-warped.y)*(b.x-warped.x)
      assert.ok(determinant>0,'no fold can merge the two sides or invent an extra crossing')
    }
  }
  const left=Array.from({length:7},(_,i)=>mapArtGuidePoint({x:1+i*.5,y:11.5},20261123))
  const right=Array.from({length:7},(_,i)=>mapArtGuidePoint({x:9-i*.5,y:11.5},20261123))
  assert.ok(left.some((p,i)=>Math.abs(p.y-right[i].y)>.5),'paired ridge sections do not inherit identical mirrored profiles')
  assert.ok(Math.max(...left.map(p=>p.y))-Math.min(...left.map(p=>p.y))>.3,'ridge guides have broad shape variation, not decorative pixel noise')
})


test('a walking branch crosses a same-class road without narrowing the vehicle connection',()=>{
  let map=applyTool(createMap('steppe',21),'road',[52,53,54,55,56,57,58])
  map=applyTool(map,'footpath',[35,45,55,65,75])
  const routes=createMapArtStructure(map).routes
  const roads=routes.filter(r=>r.kind==='road'),paths=routes.filter(r=>r.kind==='footpath')
  assert.equal(roads.length,2)
  assert.equal(paths.length,2)
  assert.ok(roads.every(r=>r.sourcePoints.every(p=>p.y===5.5)))
  assert.ok(paths.every(r=>r.sourcePoints.every(p=>p.x===5.5)))
  assert.ok([...roads,...paths].every(r=>r.sourcePoints.some(p=>p.x===5.5&&p.y===5.5)))
})

test('junction inference never invents a road continuation from one edge or different road classes',()=>{
  for(const opposite of['none','dirt-road']){
    let map=applyTool(createMap('steppe',22),'road',[52,53,54])
    if(opposite!=='none')map=applyTool(map,opposite,[56,57])
    map=applyTool(map,'footpath',[35,45,55,65,75])
    const roads=createMapArtStructure(map).routes.filter(r=>r.kind==='road')
    assert.ok(roads.every(r=>r.sourcePoints.every(p=>p.x<5.5)),'only matching opposing road classes can continue through the occupied walking junction')
  }
})
