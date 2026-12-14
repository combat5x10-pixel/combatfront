import {build} from 'esbuild'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=new URL('../',import.meta.url),dir=await mkdtemp(join(tmpdir(),'academy-maps-')),outfile=join(dir,'source.mjs')
try{
 await build({entryPoints:[fileURLToPath(new URL('scripts/academy-map-source.ts',root))],bundle:true,platform:'node',format:'esm',outfile,loader:{'.webp':'empty','.png':'empty'}})
 const {ACADEMY_MAPS}=await import(pathToFileURL(outfile).href)
 // Briefing knowledge is identical on every constructor cell and restored on registration.
 const round=(_,v)=>typeof v==='number'&&!Number.isInteger(v)?Math.round(v*1000)/1000:v
 const compact=ACADEMY_MAPS.map(({map,...rest})=>({...rest,map:{...map,cells:map.cells.map(({knowledge,...cell})=>cell)}}))
 // Rounded first, then packed into palettes (src/core/maps/academy-map-codec.ts).
 const {packAcademyMap}=await import(pathToFileURL(fileURLToPath(new URL('src/core/maps/academy-map-codec.ts',root))).href)
 await writeFile(new URL('src/core/maps/academy-map-data.json',root),JSON.stringify(JSON.parse(JSON.stringify(compact,round)).map(packAcademyMap))+'\n')
 console.log('Generated '+ACADEMY_MAPS.length+' academy maps:\n'+ACADEMY_MAPS.map(m=>`${m.map.id} (${m.tier}, ${m.terrain}): blocked ${m.map.cells.filter(c=>!c.layers.passable).length}, forest ${m.map.cells.filter(c=>c.layers.vegetation!=='none').length}, built ${m.map.cells.filter(c=>c.layers.structures!=='none').length}, wet ${m.map.cells.filter(c=>c.layers.water!=='none').length}, relief ${Math.round(Math.max(...m.map.cells.map(c=>c.elevationM))-Math.min(...m.map.cells.map(c=>c.elevationM)))}m`).join('\n'))
}finally{await rm(dir,{recursive:true,force:true})}
