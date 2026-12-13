import {build} from 'esbuild'
import {writeFile} from 'node:fs/promises'
const root=new URL('../',import.meta.url)
const result=await build({entryPoints:[new URL('scripts/landscape-source.ts',root).pathname],bundle:true,platform:'node',format:'esm',write:false})
const {NEW_LANDSCAPES}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'))
await writeFile(new URL('src/core/maps/landscape-data.json',root),JSON.stringify(NEW_LANDSCAPES,null,2)+'\n')
console.log('Generated '+NEW_LANDSCAPES.length+' landscape maps')
