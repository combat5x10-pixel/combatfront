import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {applyTool,createMap,toMapDefinition,materializeWorkshopTerrain} from '../src/core/maps/mapWorkshop'
import {getMapDefinition,registerWorkshopMap} from '../src/core/maps/catalog'
import {getTraversalInfo,getTraversalInfoForMap} from '../src/core/maps/terrain'
import {assessWorkshopPlayability} from '../src/core/maps/workshopDiagnostics'
import {validArtworkTerrain,type ArtworkTerrain} from '../src/core/maps/workshopArtworkTerrain'
import {canonicalProjectJson,projectHash,validateWorkshopProject,projectImageBytes,webpDimensions} from '../shared/workshop-project'
import {mapReviewEvidence,reviewAnchorEvidence,mapCellProvenance} from '../src/ui/mapReviewEvidence'
import {assessMapArtwork} from '../src/core/maps/mapBlueprintCheck'
const rows=()=>Array.from({length:20},()=> 'ODN'.repeat(10))
function observed(kind?:string):ArtworkTerrain {const grid=rows();grid[10]='ODN'.repeat(4)+'ORX'+'ODN'.repeat(5);return {schema:1,rows:grid,...(kind?{routeRows:Array.from({length:20},(_,y)=>y===10?'NNNN'+kind+'NNNNN':'NNNNNNNNNN')}:{}),reliefRows:Array(20).fill('??????????')}}

test('canonical movement diagnostic equals registered simulation for both directions and diagonals',()=>{
 for(const id of ['flat-v1','highlands-v1','floodplain-v1'] as const){
  const map=getMapDefinition(id)
  for(let y=0;y<20;y++)for(let x=0;x<10;x++)for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   if(x+dx<0||x+dx>=10||y+dy<0||y+dy>=20)continue
   assert.deepEqual(getTraversalInfoForMap(map,{col:x,row:y},{col:x+dx,row:y+dy}),getTraversalInfo(id,{col:x,row:y},{col:x+dx,row:y+dy}))
  }
 }
})
test('diagnostics distinguish blocked starts and disconnected land without mutation or changing acceptance',()=>{
 const base=createMap('steppe',10),water=applyTool(base,'lake',Array.from({length:200},(_,i)=>i)),map=toMapDefinition(water,'workshop-preview','Water'),before=JSON.stringify(map)
 const report=assessWorkshopPlayability(map,{seed:1})
 assert.equal(report.blockedCells.length,200);assert.equal(report.issues.filter(i=>i.kind==='blocked-start').length,4);assert.equal(JSON.stringify(map),before)
 const barrier=toMapDefinition(applyTool(base,'lake',Array.from({length:10},(_,i)=>100+i)),'workshop-preview','Barrier')
 assert.equal(assessWorkshopPlayability(barrier).issues.filter(i=>i.kind==='disconnected').length,2)
 const passage=toMapDefinition(applyTool(applyTool(base,'lake',Array.from({length:10},(_,i)=>100+i)),'ford',[104]),'workshop-preview','Ford')
 assert.equal(assessWorkshopPlayability(passage).issues.filter(i=>i.kind==='disconnected').length,0)
})
test('typed ford, bridge, unknown crossing and footpath retain distinct movement; historical X is unchanged',()=>{
 const base=createMap('steppe',1)
 const crossing=(kind?:string)=>toMapDefinition({...base,acceptedArt:{terrain:observed(kind)}} as any,'workshop-preview','Route')
 assert.equal(crossing('F').edges.find(e=>e.a.col===4&&e.a.row===9&&e.b.row===10)?.crossing,'ford')
 assert.equal(crossing('B').edges.find(e=>e.a.col===4&&e.a.row===9&&e.b.row===10)?.crossing,'bridge')
 assert.equal(crossing('?').edges.find(e=>e.a.col===4&&e.a.row===9&&e.b.row===10)?.crossing,'crossing')
 assert.equal(crossing().edges.find(e=>e.a.col===4&&e.a.row===9&&e.b.row===10)?.crossing,'bridge')
 assert.equal(materializeWorkshopTerrain({...base,acceptedArt:{terrain:observed('P')}} as any).cells[104].infrastructure,'footpath')
 assert.equal(crossing('P').cells[104].layers.road,'none')
 assert.equal(crossing('L').cells[104].layers.passable,false)
 assert.equal(validArtworkTerrain({...observed('F'),routeRows:['F']}),false)
 assert.equal(validArtworkTerrain({...observed('F'),routeEdits:{200:'B'}}),false)
 assert.equal(validArtworkTerrain({...observed('F'),routeEdits:{104:'F'}}),true)
})
test('comparison inventories every anchor and never treats unmentioned objects or manual fixes as confirmed',()=>{
 const map=applyTool(applyTool(createMap('steppe',1),'village',[22,23,172,173]),'road',[11,21,31])
 const terrain:ArtworkTerrain={...observed('F'),layoutReview:{status:'mismatch',issues:['settlement-2 отсутствует.']},edits:{104:{elevationM:400}}}
 const evidence=mapReviewEvidence(map,terrain)
 assert.equal(evidence.filter(i=>i.label==='Поселение').length,2)
 assert.ok(evidence.find(i=>i.id==='settlement-2')?.verdict.includes('отсутствует'))
 assert.ok(evidence.find(i=>i.id==='settlement-1')?.verdict.includes('не сохранён'))
 assert.equal(mapCellProvenance(map,terrain,104).height,'Высота задана автором после проверки')
 assert.equal(mapCellProvenance(map,terrain,104).relief,'Форма не определена')
 assert.equal(assessMapArtwork(map,terrain).reviewPassed,false)
})
test('complete project verifies image and project digests, preserves manual layers and rejects missing/tampered media',async()=>{
 const bytes=new Uint8Array(await readFile('src/assets/campaign/awards/thumbnails/iron@1x.webp'))
 const terrain:ArtworkTerrain={...observed('F'),routeEdits:{104:'P'},edits:{7:{elevationM:345,layers:{passable:false}}},layoutReview:{status:'mismatch',issues:['Озеро отсутствует.']}}
 const key='a'.repeat(64),payload={format:'kombat-map-project',version:1,name:'Карты',exportedAt:100,source:{id:'local',revision:4},map:{...createMap('steppe',10),notes:[{text:'Север',cells:[4]}],acceptedArt:{key,recipe:'b'.repeat(64),terrain}},images:[{key,mime:'image/webp',sha256:await projectHash(bytes),data:Buffer.from(bytes).toString('base64')}]}
 const packageValue={...payload,sha256:await projectHash(canonicalProjectJson(payload))}
 assert.deepEqual((await validateWorkshopProject(JSON.parse(JSON.stringify(packageValue)))).map,payload.map)
 assert.deepEqual(webpDimensions(bytes),{width:92,height:108})
 await assert.rejects(validateWorkshopProject({...packageValue,name:'tampered'}),/сумма/)
 await assert.rejects(validateWorkshopProject({...packageValue,images:[]}),/отсутствует/)
 const broken=structuredClone(packageValue);broken.images[0].sha256='c'.repeat(64)
 await assert.rejects(validateWorkshopProject(broken),/сумма/)
 const malformed=structuredClone(packageValue);malformed.map.acceptedArt.terrain.routeEdits={200:'P'}
 await assert.rejects(validateWorkshopProject(malformed),/формат/)
 const reordered={...packageValue,map:Object.fromEntries(Object.entries(packageValue.map).reverse())}
 assert.equal((await validateWorkshopProject(reordered)).sha256,packageValue.sha256)
})
test('many registered maps retain recipes while decoded photographs are bounded and reload exactly',async t=>{
 class FakeImage {src='';decoding='';removeAttribute(){this.src=''}}
 t.mock.method(globalThis.URL,'createObjectURL',blob=>'blob:'+String((blob as Blob).size)+':'+crypto.randomUUID())
 const revoked:string[]=[];t.mock.method(globalThis.URL,'revokeObjectURL',url=>revoked.push(String(url)))
 Object.defineProperty(globalThis,'Image',{value:FakeImage,configurable:true});t.after(()=>Reflect.deleteProperty(globalThis,'Image'))
 const {registerMapPhotoLoader,loadMapPhoto,getMapTexture,MAX_WORKSHOP_PHOTOS}=await import('../src/core/maps/render')
 const entries=Array.from({length:30},(_,i)=>{const map=toMapDefinition(createMap('steppe',i),('workshop-map-'+i.toString(16).padStart(64,'0')) as any,'Map '+i);registerWorkshopMap(map);return map})
 let reads=0
 for(const map of entries)registerMapPhotoLoader(map.id,async()=>{reads++;return new Blob([map.name],{type:'image/webp'})})
 assert.equal(reads,0)
 for(const map of entries){await loadMapPhoto(map.id);getMapTexture(map.id)}
 assert.equal(reads,30);assert.equal(entries.filter(m=>!!m.backgroundUrl).length,MAX_WORKSHOP_PHOTOS);assert.equal(revoked.length,27)
 const last=entries.at(-1)!.backgroundUrl
 await loadMapPhoto(entries[0].id)
 assert.equal(reads,31);assert.ok(entries[0].backgroundUrl);assert.equal(entries.at(-1)!.backgroundUrl,last)
 assert.equal(getMapDefinition(entries[0].id).cells.length,200)
 let failures=0;registerMapPhotoLoader(entries[1].id,async()=>{failures++;throw Error('offline')})
 await assert.rejects(loadMapPhoto(entries[1].id));await loadMapPhoto(entries[1].id);assert.equal(failures,1)
})
test('award derivatives preserve originals, cropping dimensions, SHA and size budget',async()=>{
 const manifest=JSON.parse(await readFile('src/assets/campaign/awards/thumbnails/manifest.json','utf8'))
 assert.equal(manifest.items.length,21)
 for(const item of manifest.items){
  const bytes=new Uint8Array(await readFile(item.path)),source=new Uint8Array(await readFile(item.source))
  assert.equal(await projectHash(source),item.sourceSha256);assert.equal(await projectHash(bytes),item.sha256)
  assert.deepEqual(webpDimensions(bytes),{width:item.size[0],height:item.size[1]});assert.equal(bytes.length,item.bytes)
  assert.ok(bytes.length<40000)
 }
 const art=await readFile('src/ui/campaignAwards.ts','utf8')
 assert.ok(art.includes('srcset='));assert.ok(art.includes('loading="lazy"'));assert.ok(!/from ['"].*awards\/(?:iron|silver)\.webp/.test(art))
})

test('large valid base64 is decoded linearly and malformed padding is rejected',()=>{
 const bytes=projectImageBytes('AAAA'.repeat(2*1024*1024))
 assert.equal(bytes.length,6*1024*1024);assert.equal(bytes[0],0);assert.equal(bytes.at(-1),0)
 for(const value of ['=AAA','AA=A','AAA==','A===','AAA!','AAAA='])assert.throws(()=>projectImageBytes(value))
 assert.equal(projectImageBytes('AA==').length,1);assert.equal(projectImageBytes('AAA=').length,2)
})

test('saved real owner findings keep missing middle settlements identifiable in the comparison inventory',async()=>{
 const source=JSON.parse(await readFile('qa/map-edit/owner-highland-regression.json','utf8'))
 const review=JSON.parse(await readFile('qa/map-edit/owner-review-regression.json','utf8'))
 const evidence=reviewAnchorEvidence(source.spatialAnchors,review.terrain)
 for(const id of ['settlement-2','settlement-3'])assert.match(evidence.find(i=>i.id===id)!.verdict,/отсутствуют/)
 assert.equal(evidence.length,source.spatialAnchors.regions.length+source.spatialAnchors.routes.length)
 assert.equal(review.terrain.reliefRows.join('').split('?').length-1,164)
})
