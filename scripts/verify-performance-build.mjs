// Deterministic build-size guard, independent of CI CPU noise. Run after the
// Worker emitter so the installed shell manifest is available for inspection.
import {readFileSync,existsSync,readdirSync} from 'node:fs'
import {join,resolve,relative} from 'node:path'
import {gzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
const dist=resolve(process.argv.find(arg=>arg.startsWith('--dist='))?.slice(7)??'dist')
const assets=new Map()
const files=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(join(directory,entry.name)):[join(directory,entry.name)])
if(existsSync(join(dist,'index.html'))){
 for(const path of files(dist))assets.set('/'+relative(dist,path).replaceAll('\\','/'),()=>readFileSync(path))
}else{
 const worker=readFileSync(join(dist,'server/index.js'),'utf8')
 const table=worker.slice(worker.indexOf('const FILES = '),worker.indexOf('function decodeBase64'))
 for(const match of table.matchAll(/"([^"\n]+)":\(\)=>import\("(\.\/assets\/asset-\d+\.js)"\)/g)){
  // Asset payloads are line-limited ES modules; import them as the Worker does.
  const payload=(await import(pathToFileURL(join(dist,'server',match[2])).href)).default
  assets.set(match[1],()=>Buffer.from(payload.body,'base64'))
 }
}
const body=path=>{const load=assets.get(path==='/'?'/index.html':path);if(!load)throw Error('Built asset missing: '+path);return load()}
const html=body('/index.html').toString('utf8')
const sw=body('/sw.js').toString('utf8')
const precache=JSON.parse(sw.match(/^const PRECACHE = (.+) \/\/ __COMBAT_PRECACHE__$/m)?.[1]??'null')
if(!Array.isArray(precache))throw Error('Built service-worker precache manifest missing')
const entries=[...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(match=>match[1]).filter(path=>path.startsWith('/assets/'))
if(!entries.length)throw Error('Application entry script missing')
const code=[...assets.keys()].filter(path=>path.startsWith('/assets/')&&/\.(?:js|css)$/.test(path))
const failures=[]
for(const path of code)if(!precache.includes(path))failures.push('Offline shell omits '+path)
for(const path of precache)if(path.startsWith('/assets/')&&!/\.(?:js|css)$/.test(path))failures.push('Large media blocks shell activation: '+path)
for(const scene of ['GameScene','BrigadeScene','AcademyScene','ReplayScene'])if(!code.some(path=>path.includes('/'+scene+'-')))failures.push('Scene is no longer independently loadable: '+scene)
const bytes=path=>body(path).length
const unique=[...new Set(precache.map(path=>path==='/'?'/index.html':path))]
const entryBytes=entries.reduce((sum,path)=>sum+bytes(path),0)
const entryGzipBytes=entries.reduce((sum,path)=>sum+gzipSync(body(path)).length,0)
const shellBytes=unique.reduce((sum,path)=>sum+bytes(path),0)
// Baseline d8: entry 4,586,353 bytes, installation 34,862,194 bytes.
// The TZ8 lazy build is ~4.00 MB entry / 6.66 MB shell. Deliberate new limits
// leave headroom but block restoration of the original eager loading pattern.
const budgets={entryBytes:4_250_000,shellBytes:7_300_000}
if(entryBytes>budgets.entryBytes)failures.push(`Entry ${entryBytes} exceeds ${budgets.entryBytes}`)
if(shellBytes>budgets.shellBytes)failures.push(`Shell ${shellBytes} exceeds ${budgets.shellBytes}`)
console.log(JSON.stringify({entryBytes,entryGzipBytes,shellBytes,codeChunks:code.length,budgets,failures},null,2))
if(failures.length)process.exitCode=1
