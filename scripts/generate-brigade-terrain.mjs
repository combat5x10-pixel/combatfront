import { build } from 'esbuild'
import { writeFile } from 'node:fs/promises'
const root=new URL('../',import.meta.url)
const result=await build({entryPoints:[new URL('scripts/brigade-terrain-source.ts',root).pathname],bundle:true,platform:'node',format:'esm',write:false})
const source=Buffer.from(result.outputFiles[0].text).toString('base64')
const {DISTRICT_LAYOUTS,createAuthoredDistrict}=await import(`data:text/javascript;base64,${source}`)
const maps=DISTRICT_LAYOUTS.map(layout=>createAuthoredDistrict(layout,''))
await writeFile(new URL('src/game/brigade/terrain-authored.json',root),JSON.stringify(maps))
console.log(`Generated ${maps.length} districts / ${maps.reduce((n,map)=>n+map.cells.length,0)} terrain cells`)
