// Offline fixture generation. Uses the same pure client composition geometry,
// description and crop specification; Sharp only encodes/composites the result.
// Run with CODEX_PRIMARY_RUNTIME_NODE_MODULES (or a local Sharp installation).
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const require=createRequire(import.meta.url)
const sharp=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES?join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'sharp'):'sharp')
const temp=await mkdtemp(join(tmpdir(),'kombat-photo-fixture-'))
try{
  const outfile=join(temp,'fixture.mjs')
  await build({entryPoints:['qa/map-photo-fixture.ts'],outfile,bundle:true,platform:'node',format:'esm',loader:{'.webp':'empty'}})
  const f=await import(pathToFileURL(outfile).href)
  const map=f.photoRegressionMap(),description=f.describeMapLandscape(map),composition=f.buildMapArtComposition(description)
  const guide=await sharp(Buffer.from(f.mapArtCompositionSvg(composition))).jpeg({quality:88}).toBuffer()
  const atlas=f.MAP_ART_STYLE_ATLAS,layers=[]
  for(const [i,crop]of f.MAP_ART_STYLE_CROPS.entries()){
    const source=resolve('src/assets/combat/expressive-v1/'+crop.asset+'-v1.webp')
    const meta=await sharp(source).metadata(),dest=f.mapArtStyleDestination(i)
    const input=await sharp(source).extract({left:Math.round(crop.x*meta.width),top:Math.round(crop.y*meta.height),width:Math.round(crop.width*meta.width),height:Math.round(crop.height*meta.height)}).resize(dest.width,dest.height).toBuffer()
    layers.push({input,left:dest.x,top:dest.y})
  }
  const style=await sharp({create:{width:atlas.width,height:atlas.height,channels:3,background:'#c9c8c1'}}).composite(layers).jpeg({quality:88}).toBuffer()
  await writeFile('qa/map-edit/landscape-guide-v5.jpg',guide)
  await writeFile('qa/map-edit/style-atlas-v5.jpg',style)
  await writeFile('qa/map-edit/photo-fixture-v5.json',JSON.stringify({layout:'landscape-photo-v5',generationRecipe:'natural-v181-refined-v1',guideRole:'composition-reference-v2',description,map},null,2)+'\n')
  const ownerDescription=await readFile('qa/map-edit/owner-composition-description.json','utf8')
  const ownerScene=f.buildMapArtComposition(ownerDescription)
  await writeFile('qa/map-edit/owner-composition-guide.jpg',await sharp(Buffer.from(f.mapArtCompositionSvg(ownerScene))).jpeg({quality:88}).toBuffer())
  await writeFile('qa/map-edit/owner-composition-fixture.json',JSON.stringify({layout:'landscape-photo-v5',generationRecipe:'natural-v181-refined-v1',guideRole:'composition-reference-v2',description:ownerDescription},null,2)+'\n')
  console.log(JSON.stringify({guideBytes:guide.length,styleBytes:style.length,routes:composition.routes.length,ownerRoutes:ownerScene.routes.length,ownerRegions:ownerScene.areas.length+ownerScene.ridges.length}))
}finally{await rm(temp,{recursive:true,force:true})}
