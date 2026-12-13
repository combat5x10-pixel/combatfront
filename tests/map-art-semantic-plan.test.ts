import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile} from 'node:fs/promises'
import {buildMapSemanticPlan} from '../server/map-art-semantic-plan.mjs'

async function fixture(){
  const input=JSON.parse(await readFile('qa/map-edit/photo-fixture-v5.json','utf8'))
  return JSON.parse(input.description)
}

test('the image prompt plan preserves intended features without forwarding exact geometric scaffolding',async()=>{
  const source=await fixture(),plan=buildMapSemanticPlan(source)
  assert.deepEqual(plan.regions.map((r:any)=>r.id),source.spatialAnchors.regions.map((r:any)=>r.id))
  assert.deepEqual(plan.routeNetwork.edges.map((r:any)=>r.id),source.spatialAnchors.routes.map((r:any)=>r.id))
  assert.deepEqual(plan.relativeOrder.northToSouth,source.spatialAnchors.northToSouth)
  assert.deepEqual(plan.relativeOrder.elevationOrder,source.spatialAnchors.elevationOrder)
  const forbidden=new Set(['bounds','center','points','passabilityRows','elevationSamplesMetres','guideLegend','grid','coordinates','geographyPolicy','placement','atPercent','spanMetres','corridor','waypointsPercent','maxDeviationMetres'])
  function inspect(value:any){
    if(!value||typeof value!=='object')return
    for(const [key,child]of Object.entries(value)){
      assert.ok(!forbidden.has(key),'generation must not reconstruct the coordinate scaffolding: '+key)
      inspect(child)
    }
  }
  inspect(plan)
  assert.ok(!/[A-J](?:1\d|20|[1-9])(?:[–-][A-J])?/.test(JSON.stringify(plan)),'sample addresses are compiled into qualitative neighborhoods')
  assert.ok(plan.regions.some((r:any)=>r.kind==='plateau'&&r.neighborhood.startsWith('southern')&&r.scale==='broad landscape region'))
  assert.ok(plan.labels.some((r:any)=>r.meaning==='Плато'))
  assert.ok(plan.notes.some((r:any)=>r.meaning.includes('два обрыва')))
})

test('the compact route graph retains both vehicle cross-connections and the footpath between barriers',async()=>{
  const source=await fixture(),plan=buildMapSemanticPlan(source),{nodes,edges}=plan.routeNetwork
  assert.equal(nodes.length,11)
  assert.equal(edges.length,12)
  const footpaths=edges.filter((r:any)=>r.kind==='footpath')
  assert.equal(footpaths.length,2)
  for(const path of footpaths)assert.deepEqual(path.widthMetres,[1,2])
  const pass=footpaths.find((r:any)=>r.terrainRelations.some((t:any)=>t.region==='cliff-barrier-1'&&t.relation==='passes east of'))
  assert.ok(pass.terrainRelations.some((t:any)=>t.region==='cliff-barrier-2'&&t.relation==='passes west of'))
  const shared=[footpaths[0].from,footpaths[0].to]
  for(const junction of shared){
    const vehicleEdges=edges.filter((r:any)=>r.kind==='road'&&(r.from===junction||r.to===junction))
    assert.equal(vehicleEdges.length,2,'a transverse vehicle connection is continuous across each walking junction')
  }
  for(const side of['west','east'])assert.ok(edges.some((r:any)=>r.kind==='road'&&r.terrainRelations.some((t:any)=>t.region==='cliff-barrier-'+(side==='west'?'1':'2')&&t.relation==='passes '+side+' of')))
  assert.equal(nodes.filter((n:any)=>n.frameConnections?.includes('north')).length,2)
  assert.equal(nodes.filter((n:any)=>n.frameConnections?.includes('south')).length,2)
})

test('non-plateau maps retain their own feature types, crossings, annotations and cover',()=>{
  const source={landscape:'floodplain',spatialAnchors:{regions:[{id:'river-1',kind:'river',center:[.55,.2],bounds:[.5,0,.6,.4],areaFraction:.04,elevationMetres:[3,4],mustBeVisible:true}],routes:[{id:'route-1',kind:'dirt-road',points:[[0,.125],[.55,.125],[1,.125]],widthMetres:[3,4],surface:'unpaved vehicle road'}],northToSouth:[],elevationOrder:[]},places:[{kind:'factory',areas:['C3–D3']}],crossings:[{kind:'bridge',at:'F3'}],groundCover:[{kind:'woods',near:'B12–D12, H18–I18'}],reliefAreas:[{kind:'slope',at:'H18–I18'}],authoredLabels:[{at:'C3',label:'Старая фабрика'}],regionalArtNotes:[{near:'F3',detail:'Один каменный мост'}],passabilityRows:[]}
  const plan=buildMapSemanticPlan(source)
  assert.equal(plan.landscapeType,'floodplain')
  assert.deepEqual(plan.regions.map((r:any)=>r.kind),['river'])
  assert.equal(plan.featureAnnotations[0].kind,'factory')
  assert.deepEqual(plan.crossings[0].routes,['route-1'])
  assert.equal(plan.crossings[0].kind,'bridge')
  assert.equal(plan.labels[0].meaning,'Старая фабрика')
  assert.equal(plan.notes[0].meaning,'Один каменный мост')
  assert.deepEqual(plan.groundCover[0].neighborhoods,['central western part','central middle part','southern eastern part'])
})


test('plain critical requirements keep the dry notch open and both cross-links north of the lakes',async()=>{
  const plan=buildMapSemanticPlan(await fixture())
  assert.ok(plan.requiredPassages.some((p:any)=>p.kind==='footpath'&&p.between.join(',')==='cliff-barrier-1,cliff-barrier-2'&&p.requirement.includes('dry notch')&&p.axis==='top-to-bottom (north–south)'))
  assert.ok(plan.requiredPassages.some((p:any)=>p.kind==='footpath'&&p.between.join(',')==='lake-1,lake-2'))
  const requirements=plan.criticalTerrainRequirements as string[]
  assert.ok(requirements.some(r=>r.includes('unbroken rock wall')&&r.includes('1–2 metre')))
  assert.ok(requirements.some(r=>r.includes('vehicle bypass on the west side')))
  assert.ok(requirements.some(r=>r.includes('vehicle bypass on the east side')))
  const links=requirements.filter(r=>r.startsWith('Retain the complete transverse'))
  assert.equal(links.length,2)
  assert.ok(links.every(r=>r.includes('north of lake-1')&&r.includes('north of lake-2')&&r.includes('vehicle widths')))
})

test('passage requirements are derived from actual routes and obstacles, never a fixed plateau template',()=>{
  const region=(id:string,bounds:number[])=>({id,kind:'cliff-barrier',bounds,center:[(bounds[0]+bounds[2])/2,(bounds[1]+bounds[3])/2],areaFraction:.02,elevationMetres:[20,100],mustBeVisible:true})
  const source:any={spatialAnchors:{regions:[region('west-rock',[.1,.3,.35,.5]),region('east-rock',[.65,.6,.9,.8])],routes:[{id:'trail',kind:'footpath',points:[[.5,.1],[.5,.4],[.5,.7],[.5,.9]],widthMetres:[1,2],surface:'single-file footpath'}]}}
  assert.deepEqual(buildMapSemanticPlan(source).requiredPassages,[],'separated north/south obstacles do not define an imaginary paired notch')
  source.spatialAnchors.regions[1]=region('east-rock',[.65,.3,.9,.5])
  assert.equal(buildMapSemanticPlan(source).requiredPassages.length,1)
  source.spatialAnchors.routes[0].points=[[.05,.1],[.05,.4],[.05,.9]]
  assert.deepEqual(buildMapSemanticPlan(source).requiredPassages,[],'a path outside both obstacles is not a central passage')
})


test('screen contract keeps lake and cliff pairs left-to-right above the southern plateau',async()=>{
  const plan=buildMapSemanticPlan(await fixture()),screen=plan.screenOrientationContract
  assert.deepEqual(screen.axes,{top:'north',bottom:'south',left:'west',right:'east'})
  for(const kind of['lake','cliff-barrier'])assert.ok(screen.leftToRight.some((p:any)=>p.left===kind+'-1'&&p.right===kind+'-2'&&p.arrangement.includes('side-by-side')))
  for(const n of[1,2]){
    assert.ok(screen.topToBottom.some((p:any)=>p.top==='lake-'+n&&p.bottom==='cliff-barrier-'+n))
    assert.ok(screen.topToBottom.some((p:any)=>p.top==='cliff-barrier-'+n&&p.bottom==='plateau-1'))
  }
  assert.ok(screen.regionAnchors.some((r:any)=>r.region==='plateau-1'&&r.vertical==='near bottom'&&r.extent.includes('left toward right')))
})

test('a quarter-turn authored scheme changes axis relations while red-player view metadata cannot',async()=>{
  const source=await fixture(),original=buildMapSemanticPlan(source).screenOrientationContract
  const turned=structuredClone(source)
  for(const r of turned.spatialAnchors.regions){
    const [w,n,e,s]=r.bounds,[x,y]=r.center
    r.bounds=[1-s,w,1-n,e];r.center=[1-y,x]
  }
  turned.spatialAnchors.northToSouth=[];turned.spatialAnchors.westToEast=[]
  for(const route of turned.spatialAnchors.routes)route.points=route.points.map(([x,y]:number[])=>[1-y,x])
  const rotatedPlan=buildMapSemanticPlan(turned),rotated=rotatedPlan.screenOrientationContract
  assert.ok(rotatedPlan.requiredPassages.some((p:any)=>p.between.join(',')==='cliff-barrier-1,cliff-barrier-2'&&p.axis==='left-to-right (west–east)'))
  for(const kind of['lake','cliff-barrier']){
    assert.ok(rotated.topToBottom.some((p:any)=>p.top===kind+'-1'&&p.bottom===kind+'-2'&&p.arrangement.includes('stacked')))
    assert.ok(!rotated.leftToRight.some((p:any)=>p.left===kind+'-1'&&p.right===kind+'-2'))
  }
  assert.ok(rotated.leftToRight.some((p:any)=>p.left==='cliff-barrier-1'&&p.right==='lake-1'))
  source.view='red';source.displayRotation=180;source.boardFlipped=true
  assert.deepEqual(buildMapSemanticPlan(source).screenOrientationContract,original,'a display-side change never reorients the world sent to generation')
})


test('an intermediate settlement cannot hide the explicit side-by-side lake requirement',async()=>{
  const source=await fixture()
  source.spatialAnchors.regions.push({id:'gap-village',kind:'settlement',bounds:[.51,.5,.59,.55],center:[.55,.525],areaFraction:.004,elevationMetres:[60,60],mustBeVisible:true})
  const screen=buildMapSemanticPlan(source).screenOrientationContract
  assert.ok(screen.leftToRight.some((p:any)=>p.left==='lake-1'&&p.right==='lake-2'&&p.arrangement.includes('side-by-side')))
})

test('the restored v181 plan retains all 15 owner regions and 14 complete route connections without numerical tracing rules',async()=>{
  const source=JSON.parse(await readFile('qa/map-edit/owner-composition-description.json','utf8')),before=JSON.stringify(source),plan=buildMapSemanticPlan(source)
  assert.equal(plan.regions.length,15)
  assert.deepEqual(plan.regions.map((r:any)=>[r.id,r.kind]),source.spatialAnchors.regions.map((r:any)=>[r.id,r.kind]))
  assert.ok(plan.regions.every((r:any)=>r.required===true))
  const edges=plan.routeNetwork.edges,nodes=plan.routeNetwork.nodes
  assert.equal(edges.length,14)
  assert.deepEqual(edges.map((r:any)=>[r.id,r.kind,r.widthMetres]),source.spatialAnchors.routes.map((r:any)=>[r.id,r.kind,r.widthMetres]))
  const junctions=new Map<string,string>()
  for(const route of source.spatialAnchors.routes){
    const edge=edges.find((r:any)=>r.id===route.id)
    for(const [point,node]of[[route.points[0],edge.from],[route.points.at(-1),edge.to]]){
      const key=JSON.stringify(point)
      if(junctions.has(key))assert.equal(node,junctions.get(key),'Shared source endpoints remain one physical junction')
      junctions.set(key,node)
      assert.ok(nodes.some((n:any)=>n.id===node))
    }
  }
  assert.equal(new Set(junctions.values()).size,junctions.size,'Separate junctions must not be merged')
  assert.deepEqual(edges.filter((r:any)=>r.kind==='railway').map((r:any)=>r.id),['route-1','route-2'])
  for(const [id,side]of[['route-10','west'],['route-14','east']])assert.ok(edges.find((r:any)=>r.id===id).terrainRelations.some((r:any)=>r.region.startsWith('cliff-barrier-')&&r.relation==='passes '+side+' of'))
  assert.ok(plan.requiredPassages.some((p:any)=>p.route==='route-13'&&p.between.join(',')==='cliff-barrier-1,cliff-barrier-2'))
  assert.ok(plan.screenOrientationContract.leftToRight.some((p:any)=>p.left==='lake-1'&&p.right==='lake-2'))
  assert.ok(plan.regions.some((r:any)=>r.id==='elevated-landmass-1'&&r.neighborhood.startsWith('southern')))
  const forbidden=new Set(['geographyPolicy','placement','atPercent','spanMetres','corridor','waypointsPercent','maxDeviationMetres','bounds','center','points','passabilityRows','elevationSamplesMetres','grid'])
  function inspect(value:any){if(!value||typeof value!=='object')return;for(const [key,child]of Object.entries(value)){assert.ok(!forbidden.has(key),'The restored generation path must not impose '+key);inspect(child)}}
  inspect(plan)
  assert.equal(JSON.stringify(source),before,'The saved source stays unchanged')
})
