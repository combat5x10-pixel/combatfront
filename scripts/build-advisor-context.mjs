import {build} from 'esbuild'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const root=resolve(import.meta.dirname,'..'),temp=await mkdtemp(join(tmpdir(),'combat-context-'))
try{
 await build({stdin:{contents:`import './src/game/brigade/terrain';import {getMapDefinition} from './src/core/maps/catalog';import {getTraversalInfo} from './src/core/maps/terrain';import {getOperationalBriefing} from './src/core/maps/operationalBriefing';import spawns from './src/game/brigade/world-spawns.json';export default Array.from({length:9},(_,i)=>{const map=getMapDefinition(('brigade-'+i) as any),b=getOperationalBriefing(map.id);return {district:i,name:map.name,story:b.story,spawns:spawns[i],cells:b.allPoints,crossings:b.crossings,closedEdges:b.closedEdges,adjacency:b.allPoints.map((c:any)=>{const a={col:c.index%10,row:Math.floor(c.index/10)};return [[1,0],[-1,0],[0,1],[0,-1]].map(([x,y])=>({col:a.col+x,row:a.row+y})).filter(q=>q.col>=0&&q.col<10&&q.row>=0&&q.row<20&&getTraversalInfo(map.id,a,q).passable).map(q=>q.row*10+q.col)})}})`,resolveDir:root,loader:'ts'},outfile:join(temp,'context.mjs'),bundle:true,platform:'node',format:'esm',loader:{'.webp':'empty','.png':'empty'}})
 const data=(await import(pathToFileURL(join(temp,'context.mjs')).href)).default
 await writeFile(join(root,'server/advisor-context.json'),JSON.stringify(data))
}finally{await rm(temp,{recursive:true,force:true})}
