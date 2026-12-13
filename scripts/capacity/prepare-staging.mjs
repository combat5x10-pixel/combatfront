import {cp,mkdir,readFile,writeFile,rm,symlink,access} from 'node:fs/promises'
import {resolve,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
const args=Object.fromEntries(process.argv.slice(2).map(s=>{const[k,...v]=s.replace(/^--/,'').split('=');return[k,v.join('=')]}))
if(!args.source||!args.staging||!args.sourceCommit)throw Error('Required --source=<checkout> --sourceCommit=<git SHA> --staging=<isolated Sites checkout>')
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../..'),source=resolve(args.source),staging=resolve(args.staging),upstream=join(staging,'upstream')
const hosting=JSON.parse(await readFile(join(staging,'.openai/hosting.json'),'utf8'))
if(hosting.project_id!=='appgprj_6b171e5d01788191ab77c0d1afeb29d5'||hosting.d1!=='DB'||hosting.r2!=='REPLAYS')throw Error('Only the existing isolated capacity Sites project is authorized')
if(!/^[a-f0-9]{40}$/.test(args.sourceCommit))throw Error('Exact source commit required')
// Replace reproducible test-fixture sources only. No database or object cleanup.
await rm(upstream,{recursive:true,force:true});await mkdir(upstream,{recursive:true})
for(const dir of['server','shared','src','deployment'])await cp(join(source,dir),join(upstream,dir),{recursive:true,filter:path=>!(/\.[^/]+$/.test(path))||/\.(ts|mjs|json)$/.test(path)})
await cp(join(source,'drizzle'),join(upstream,'drizzle'),{recursive:true})
await rm(join(staging,'drizzle'),{recursive:true,force:true});await cp(join(source,'drizzle'),join(staging,'drizzle'),{recursive:true})
for(const file of['tsconfig.json','package.json','package-lock.json'])await cp(join(source,file),join(upstream,file))
await mkdir(join(upstream,'scripts'),{recursive:true});await cp(here,join(upstream,'scripts/capacity'),{recursive:true})
await writeFile(join(staging,'PROVENANCE.json'),JSON.stringify({sourceCommit:args.sourceCommit,fixture:'kombat-v193-capacity-r2',sourceProject:'appgprj_6a9fbb81e32481919a35eb59127b5158',isolated:true},null,2)+'\n')
await writeFile(join(staging,'build.mjs'),`import {execFileSync} from 'node:child_process'\nimport {readFileSync} from 'node:fs'\nconst {sourceCommit}=JSON.parse(readFileSync(new URL('./PROVENANCE.json',import.meta.url)))\nexecFileSync(process.execPath,['upstream/scripts/capacity/build.mjs','--source=upstream','--sourceCommit='+sourceCommit,'--out=/tmp/kombat-capacity-staging-runner','--fixtureOut=dist','--hosting=.openai/hosting.json'],{cwd:new URL('.',import.meta.url),stdio:'inherit'})\n`)
const pkg=JSON.parse(await readFile(join(source,'package.json'),'utf8'))
await writeFile(join(staging,'package.json'),JSON.stringify({name:'kombat-isolated-capacity',version:'2.0.0',private:true,type:'module',scripts:{build:'node build.mjs'},dependencies:pkg.dependencies,devDependencies:{esbuild:'0.21.5'}},null,2)+'\n')
// This local dependency link is not part of the source archive; npm install in
// a fresh checkout can supply the declared dependencies instead.
try{await access(join(staging,'node_modules'))}catch{await symlink(join(repo,'node_modules'),join(staging,'node_modules'),'dir')}
execFileSync(process.execPath,['build.mjs'],{cwd:staging,stdio:'inherit'})
console.log(JSON.stringify({event:'private-staging-ready',staging,sourceCommit:args.sourceCommit,projectId:hosting.project_id}))
