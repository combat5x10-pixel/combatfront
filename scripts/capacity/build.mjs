import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve,dirname,join,relative} from 'node:path'
import {mkdir,readFile,readdir,writeFile,copyFile,cp,access} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {FIXTURE} from './support.mjs'
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../..')
const args=Object.fromEntries(process.argv.slice(2).map(s=>{const[k,...v]=s.replace(/^--/,'').split('=');return[k,v.join('=')]}))
const source=resolve(args.source??repo),out=resolve(args.out??join(tmpdir(),'kombat-capacity-build'))
const {build,version:esbuildVersion}=createRequire(join(repo,'package.json'))('esbuild')
async function sourceHash(){const hash=createHash('sha256')
async function hashTree(path){for(const name of(await readdir(path,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){const child=join(path,name.name);if(name.isDirectory())await hashTree(child);else if(/\.(ts|mjs|json|sql)$/.test(name.name)){hash.update(relative(source,child));hash.update(await readFile(child))}}}
for(const dir of['server','shared','src','drizzle','deployment'])await hashTree(join(source,dir));return hash.digest('hex')}
const initialHash=await sourceHash();let admissionAvailable=false;try{await access(join(source,'server/admission.mjs'));admissionAvailable=true}catch{}
let sourceCommit=args.sourceCommit??'uncommitted';try{if(!args.sourceCommit)sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:source,encoding:'utf8'}).trim()}catch{}
const metadata={schema:2,admissionAvailable,sourceCommit,sourceHash:initialHash,fixture:FIXTURE,esbuildVersion,builtAt:new Date().toISOString()}
await mkdir(out,{recursive:true})
const options={nodePaths:[join(repo,'node_modules')],bundle:true,format:'esm',target:'es2022',tsconfig:join(source,'tsconfig.json'),define:{__CAPACITY_BUILD__:JSON.stringify(metadata),__CAPACITY_SOURCE__:JSON.stringify(source)},plugins:[{name:'selected-game-source',setup(b){b.onResolve({filter:/^capacity-optional-admission$/},()=>({path:'admission',namespace:'capacity-optional'}));b.onLoad({filter:/.*/,namespace:'capacity-optional'},()=>({contents:admissionAvailable?'export {handleAdmissionRequest} from '+JSON.stringify(join(source,'server/admission.mjs')):'export const handleAdmissionRequest=async()=>Response.json({error: "Admission unavailable in this source"},{status:404})',loader:'js',resolveDir:source}));b.onResolve({filter:/^capacity-source\//},args=>b.resolve('./'+args.path.slice('capacity-source/'.length),{resolveDir:source,kind:args.kind}));b.onResolve({filter:/\.(png|webp|woff|ttf)$/},args=>({path:args.path,namespace:'capacity-assets'}));b.onLoad({filter:/.*/,namespace:'capacity-assets'},()=>({contents:'export default "capacity-asset-not-rendered"',loader:'js'}))}}]}
await build({...options,platform:'node',entryPoints:[join(here,'runner.ts')],outfile:join(out,'runner.mjs'),banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"}})
await copyFile(join(here,'sqlite-worker.mjs'),join(out,'sqlite-worker.mjs'))
await writeFile(join(out,'build.json'),JSON.stringify(metadata,null,2)+'\n')
if(args.fixtureOut){const fixtureOut=resolve(args.fixtureOut);await mkdir(join(fixtureOut,'server'),{recursive:true});await build({...options,platform:'browser',entryPoints:[join(here,'fixture-worker.ts')],outfile:join(fixtureOut,'server/index.js')});await mkdir(join(fixtureOut,'.openai'),{recursive:true});await cp(join(source,'drizzle'),join(fixtureOut,'.openai/drizzle'),{recursive:true});if(args.hosting){const hosting=JSON.parse(await readFile(resolve(args.hosting),'utf8'));if(hosting.project_id==='appgprj_6a9fbb81e32481919a35eb59127b5158'||hosting.d1!=='DB'||hosting.r2!=='REPLAYS')throw Error('An isolated Sites hosting.json with DB/REPLAYS is required');await writeFile(join(fixtureOut,'.openai/hosting.json'),JSON.stringify(hosting,null,2)+'\n')}await writeFile(join(fixtureOut,'capacity-build.json'),JSON.stringify(metadata,null,2)+'\n')}
if(await sourceHash()!==initialHash)throw Error('Game source changed during build; freeze source and rebuild')
console.log(JSON.stringify({event:'capacity-built',out,...metadata}))
