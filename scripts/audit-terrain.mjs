import {build} from 'esbuild'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
const temporary=await mkdtemp(join(tmpdir(),'combat-terrain-audit-'))
try{
 await build({entryPoints:['scripts/terrain-audit.ts'],bundle:true,platform:'node',format:'esm',loader:{'.webp':'file','.png':'file'},outfile:join(temporary,'audit.mjs')})
 const result=spawnSync(process.execPath,[join(temporary,'audit.mjs')],{stdio:'inherit'})
 process.exitCode=result.status??1
}finally{await rm(temporary,{recursive:true,force:true})}
