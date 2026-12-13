// Measures the built client the way a cold browser loads it (TZ 2026-12-13).
//   node scripts/measure-client.mjs [--dist=dist] [--json=out.json]
// Reads either a plain Vite dist/ or the emitted Worker (dist/server/assets).
// First screen = index.html scripts and modulepreloads plus every chunk they
// import statically, recursively. Dynamic import() targets are excluded: they
// load with their screen. The time estimate uses the Lighthouse mobile profile
// (1.6 Mbit/s, 150 ms RTT, gzip transfer): RTT per request-chain level plus
// transfer time. It is a calculation, not a field measurement.
import {readFileSync,existsSync,readdirSync,writeFileSync} from 'node:fs'
import {join,resolve,relative,posix} from 'node:path'
import {gzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'

const arg=name=>process.argv.find(value=>value.startsWith(`--${name}=`))?.slice(name.length+3)
const dist=resolve(arg('dist')??'dist')
const assets=new Map()
const walk=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(directory,entry.name)):[join(directory,entry.name)])
if(existsSync(join(dist,'index.html'))){
  for(const path of walk(dist)){const name='/'+relative(dist,path).replaceAll('\\','/');if(!name.startsWith('/server/')&&!name.startsWith('/.openai/'))assets.set(name,()=>readFileSync(path))}
}else{
  const worker=readFileSync(join(dist,'server/index.js'),'utf8')
  const table=worker.slice(worker.indexOf('const FILES = '),worker.indexOf('function decodeBase64'))
  for(const match of table.matchAll(/"([^"\n]+)":\(\)=>import\("(\.\/assets\/asset-\d+\.js)"\)/g)){
    const payload=(await import(pathToFileURL(join(dist,'server',match[2])).href)).default
    assets.set(match[1],()=>Buffer.from(payload.body,'base64'))
  }
}
const cache=new Map()
const body=path=>{if(!cache.has(path)){const load=assets.get(path);if(!load)throw Error('Built asset missing: '+path);cache.set(path,load())}return cache.get(path)}
const kind=path=>/\.js$/.test(path)?'js':/\.css$/.test(path)?'css':/\.json$/.test(path)?'json':/\.(webp|png|jpe?g|svg|ico)$/.test(path)?'image':/\.(woff2?|ttf)$/.test(path)?'font':'other'
const totals={}
for(const path of assets.keys()){const k=kind(path);totals[k]=(totals[k]??0)+body(path).length}

const html=body('/index.html').toString('utf8')
const roots=[...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map(match=>match[1])
const staticImports=path=>{
  if(!path.endsWith('.js'))return []
  const source=body(path).toString('utf8'),found=new Set()
  // Static ESM edges only: `import"./x.js"`, `import{a}from"./x.js"`, `export*from"./x.js"`.
  for(const match of source.matchAll(/(?:^|[;\s}])(?:import|export)\s*(?:[\w${},*\s]+?\s*from\s*)?["'](\.\.?\/[^"']+\.js)["']/g))
    found.add(posix.join(posix.dirname(path),match[1]))
  return [...found]
}
const depth=new Map(roots.map(path=>[path,1]))
const queue=[...roots]
while(queue.length){
  const path=queue.shift()
  for(const next of staticImports(path))if(!depth.has(next)){depth.set(next,depth.get(path)+1);queue.push(next)}
}
const firstScreen=[...depth.keys()].sort()
const js=firstScreen.filter(path=>path.endsWith('.js')),css=firstScreen.filter(path=>path.endsWith('.css'))
const sum=paths=>paths.reduce((total,path)=>total+body(path).length,0)
const gzip=paths=>paths.reduce((total,path)=>total+gzipSync(body(path),{level:9}).length,0)
// Locale packs requested at start-up for the default non-Russian language.
const locales=[...assets.keys()].filter(path=>/\/(?:uk|en)(?:-[a-z]+)?-[\w-]+\.json$/.test(path)||/\/(?:uk|en)\.json$/.test(path)).sort()
// Start-up pack: <lang>-core-<hash>.json, or the former single <lang>-<hash>.json.
const split=locales.some(path=>/\/(?:uk|en)-core-/.test(path))
const coreLocales=locales.filter(path=>split?/\/(?:uk|en)-core-/.test(path):/\/(?:uk|en)-[\w-]+\.json$/.test(path))
const localeBytes=Object.fromEntries(locales.map(path=>[path,body(path).length]))
const ukCore=coreLocales.filter(path=>path.includes('/uk')).reduce((max,path)=>Math.max(max,body(path).length),0)
const ukCoreGzip=coreLocales.filter(path=>path.includes('/uk')).reduce((max,path)=>Math.max(max,gzipSync(body(path),{level:9}).length),0)
const chain=Math.max(...depth.values())+1
// Each screen group: its chunk's static closure beyond the first screen, plus
// the translation packs its screen requests (uk).
const closureOf=root=>{const seen=new Set([root]),queue=[root];while(queue.length)for(const next of staticImports(queue.shift()))if(!seen.has(next)){seen.add(next);queue.push(next)};return [...seen]}
const chunk=prefix=>[...assets.keys()].find(path=>path.startsWith('/assets/'+prefix+'-')&&path.endsWith('.js'))
const groups={battle:['GameScene'],brigade:['BrigadeScene'],academy:['AcademyScene'],workshop:['mapWorkshopBriefing','mapEditor'],campaign:['CampaignScene']}
const groupSizes={}
for(const [group,prefixes] of Object.entries(groups)){
  const files=new Set(prefixes.map(chunk).filter(Boolean).flatMap(closureOf).filter(path=>!depth.has(path)))
  const pack=locales.find(path=>path.startsWith(`/assets/uk-${group}-`))
  groupSizes[group]={jsBytes:sum([...files]),chunks:files.size,ukPackBytes:pack?body(pack).length:null}
}
const transferBytes=gzipSync(Buffer.from(html)).length+gzip(firstScreen)+ukCoreGzip
const seconds=chain*0.15+transferBytes*8/1.6e6
const result={
  totals,
  clientJsAndJsonBytes:(totals.js??0)+(totals.json??0),
  largestJs:[...assets.keys()].filter(path=>path.endsWith('.js')).map(path=>[path,body(path).length]).sort((a,b)=>b[1]-a[1]).slice(0,5),
  firstScreen:{js:js.map(path=>[path,body(path).length]),jsBytes:sum(js),jsGzipBytes:gzip(js),cssBytes:sum(css),ukLocaleBytes:ukCore,ukLocaleGzipBytes:ukCoreGzip,requestChain:chain,transferGzipBytes:transferBytes,estimatedSecondsLighthouseMobile:+seconds.toFixed(2)},
  groups:groupSizes,
  locales:localeBytes,
}
console.log(JSON.stringify(result,null,1))
if(arg('json'))writeFileSync(arg('json'),JSON.stringify(result,null,1)+'\n')
