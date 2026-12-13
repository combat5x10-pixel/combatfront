import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const assets=[...Array.from({length:67},(_,i)=>'/assets/chunk-'+i+'.js'),'/assets/style.css']
const mime=(path:string)=>path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.webp')?'image/webp':'text/html'
function install(fail=false,invalidPath?:string){
 let done:Promise<void>,active=0,peak=0;const installed:string[]=[],requests:Array<{path:string;cache?:string}>=[],handlers:Record<string,Function>={}
 const source=readFileSync('public/sw.js','utf8').replace(/^const PRECACHE = .*$/m,'const PRECACHE = '+JSON.stringify(assets))
 runInNewContext(source,{self:{addEventListener:(name:string,fn:Function)=>handlers[name]=fn},caches:{open:async()=>({put:async(path:string)=>{installed.push(path)}})},fetch:async(path:string,options:{cache?:string})=>{
  requests.push({path,cache:options?.cache})
  active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,1));active--
  if(fail&&path===assets[8])throw new Error('download interrupted')
  return new Response(path===invalidPath?'<html>Old app shell</html>':'asset',{headers:{'content-type':path===invalidPath?'text/html':mime(path)}})
 }})
 handlers.install({waitUntil:(p:Promise<void>)=>done=p})
 return {done:done!,installed,requests,peak:()=>peak}
}
test('complete offline install downloads at most four assets at once',async()=>{
 const result=install();await result.done;assert.deepEqual(result.installed,assets);assert.equal(result.peak(),4)
 assert.ok(result.requests.every(request=>request.cache==='reload'),'install must bypass prior immutable HTML responses')
})
test('interrupted offline install cannot activate a partial shell',async()=>{
 const result=install(true);await assert.rejects(result.done,/download interrupted/);assert.equal(result.installed.length,8)
})
test('HTML returned with status 200 for a JS or CSS asset cannot install an offline shell',async()=>{
 for(const path of [assets[8],assets.at(-1)!]){
  const result=install(false,path)
  await assert.rejects(result.done,/Invalid offline asset/)
  assert.equal(result.installed.includes(path),false)
  assert.ok(result.installed.length<assets.length)
 }
})

function worker(fetcher?:(path:string)=>Response) {
 const stores=new Map<string,Map<string,any>>(),handlers:Record<string,Function>={},downloads:string[]=[],fetchOptions:Array<{cache?:string}|undefined>=[]
 const key=(request:any)=>typeof request==='string'?request:request.url
 const caches={open:async(name:string)=>{
  if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name)!
  return {match:async(request:any)=>store.get(key(request)),put:async(request:any,value:any)=>{store.set(key(request),value)},keys:async()=>[...store.keys()],delete:async(request:any)=>store.delete(key(request)),addAll:async()=>{}}
 },keys:async()=>[...stores.keys()],delete:async(name:string)=>stores.delete(name)}
 runInNewContext(readFileSync('public/sw.js','utf8'),{URL,self:{location:{origin:'https://game.test'},addEventListener:(name:string,fn:Function)=>handlers[name]=fn},caches,fetch:async(request:any,options?:{cache?:string})=>{
  const path=key(request);downloads.push(path);fetchOptions.push(options)
  return fetcher?fetcher(path):new Response('valid asset',{headers:{'content-type':mime(new URL(path).pathname)}})
 }})
 return {stores,downloads,fetchOptions,handlers,async request(path:string,mode?:string){let response:Promise<any>|undefined;const pending:Promise<any>[]=[]
  handlers.fetch({request:{method:'GET',url:'https://game.test'+path,mode},respondWith:(p:Promise<any>)=>response=p,waitUntil:(p:Promise<any>)=>pending.push(p)})
  const result=await response;await Promise.all(pending);return result
 }}
}
test('maps cache on demand separately from executable chunks and eviction is bounded',async()=>{
 const w=worker()
 await w.request('/assets/GameScene-hash.js');await w.request('/assets/map-0.webp');await w.request('/assets/map-0.webp')
 assert.equal(w.downloads.length,2)
 assert.ok(w.stores.get('combat-sector-shell-dev')?.has('https://game.test/assets/GameScene-hash.js'))
 assert.ok(w.stores.get('combat-sector-media-v1')?.has('https://game.test/assets/map-0.webp'))
 for(let i=1;i<70;i++)await w.request(`/assets/map-${i}.webp`)
 assert.equal(w.stores.get('combat-sector-media-v1')?.size,64)
 assert.equal(w.stores.get('combat-sector-media-v1')?.has('https://game.test/assets/map-0.webp'),false)
 assert.equal(w.stores.get('combat-sector-shell-dev')?.size,1)
})

test('poisoned cached HTML is removed and JS/CSS recovery bypasses the HTTP cache',async()=>{
 for(const path of ['/assets/GameScene-hash.js','/assets/screen-hash.css']){
  const w=worker(),url='https://game.test'+path
  w.stores.set('combat-sector-shell-dev',new Map([[url,new Response('<html>Old shell</html>',{headers:{'content-type':'text/html'}})]]))
  const response=await w.request(path)
  assert.equal(await response.text(),'valid asset')
  assert.equal(w.fetchOptions[0]?.cache,'reload')
  assert.equal(w.stores.get('combat-sector-shell-dev')?.get(url).headers.get('content-type'),mime(path))
  await w.request(path)
  assert.equal(w.downloads.length,1,'validated cached assets remain reusable')
 }
})

test('HTML from the network cannot be served or cached as executable content',async()=>{
 for(const path of ['/assets/missing.js','/assets/missing.css']){
  const w=worker(()=>new Response('<html>Fallback</html>',{headers:{'content-type':'text/html'}}))
  await assert.rejects(w.request(path),/Invalid executable asset/)
  assert.equal(w.stores.get('combat-sector-shell-dev')?.size,0)
 }
})
test('shell replacement preserves hashed media and never caches API/auth requests',async()=>{
 const w=worker();await w.request('/assets/map.webp')
 w.stores.set('combat-sector-shell-old',new Map());w.stores.set('combat-sector-shell-dev',new Map());w.stores.set('unrelated',new Map())
 let activation!:Promise<void>;w.handlers.activate({waitUntil:(p:Promise<void>)=>activation=p});await activation
 assert.equal(w.stores.has('combat-sector-shell-old'),false);assert.equal(w.stores.has('combat-sector-media-v1'),true);assert.equal(w.stores.has('unrelated'),true)
 await w.request('/api/academy');await w.request('/__/auth/handler');assert.equal(w.downloads.length,1)
})

test('online navigation cannot poison the version-pinned offline shell with newer HTML',async()=>{
 const w=worker();const installed={version:'installed'}
 w.stores.set('combat-sector-shell-dev',new Map([['/index.html',installed]]))
 await w.request('/','navigate')
 assert.equal(w.stores.get('combat-sector-shell-dev')?.get('/index.html'),installed)
})
