if(!['localhost','127.0.0.1','terminal.local'].includes(location.hostname))throw Error('Local QA only')

// Only synthetic device-local data. The editor runs its real cached-image and
// acceptance paths, while every API, provider and Firebase request is blocked.
const localFetch=globalThis.fetch.bind(globalThis)
let blockedRequests=0
globalThis.fetch=async(input:RequestInfo|URL,init?:RequestInit)=>{
  const request=input instanceof Request?input:new Request(new URL(String(input),location.href),init)
  const url=new URL(request.url)
  if(url.origin!==location.origin || url.pathname.startsWith('/api/') || request.method!=='GET'){
    blockedRequests++
    throw Error('Network API disabled in local map QA')
  }
  return localFetch(request)
}
XMLHttpRequest.prototype.open=function(){blockedRequests++;throw Error('XHR disabled in local map QA')}
const report=(message:string)=>parent.postMessage({qa:'map-blueprint-review',message},location.origin)

try{
  const [{auth},{applyTool,createMap},{createMapStorage},{mapArtKey},{openMapEditor},{default:photo}]=await Promise.all([
    import('../src/firebase/config'),import('../src/core/maps/mapWorkshop'),import('../src/game/mapEditorStorage'),
    import('../src/game/mapArt'),import('../src/ui/mapEditor'),import('../src/assets/combat/expressive-v1/mining-v1.webp'),
  ])
  await auth.authStateReady()
  const owner='qa-map-blueprint-'+crypto.randomUUID(),key='d'.repeat(64)
  Object.defineProperty(auth,'currentUser',{configurable:true,writable:true,value:{uid:owner,getIdToken:async()=>{throw Error('QA must use only cached artwork')}}})
  let map=applyTool(createMap('plateau',83),'road',Array.from({length:18},(_,i)=>[(i+1)*10+1,(i+1)*10+8]).flat())
  map=applyTool(map,'footpath',Array.from({length:10},(_,i)=>(i+6)*10+5))
  map=applyTool(map,'cliff',[112,113,114,116,117,122,123,124,126,127])
  map=applyTool(map,'village',[22,23,32,33,172,173])
  const cells=Array<string>(200).fill('ODN')
  for(const i of [55,65,75,85,95,105,115,125,135,145])cells[i]='ODT'
  for(const i of [64,65,74,75])cells[i]='IDN'
  cells[12]='OLN'
  const terrain={schema:1 as const,shorelineVersion:2 as const,projection:'orthographic' as const,
    rows:Array.from({length:20},(_,y)=>cells.slice(y*10,y*10+10).join('')),crossingCenters:[],
    layoutReview:{status:'mismatch' as const,issues:['На снимке вместо плато появилась шахта с терриконами.','Не видны две обходные дороги и центральная тропа между обрывами.']}}
  const reviewed={...map,reviewedArt:{key,terrain}}
  const blob=await (await fetch(photo)).blob()
  const cache=await caches.open('workshop-landscape-art-v1')
  await cache.put('/__workshop-art/'+encodeURIComponent(owner)+'/'+key,new Response(blob,{headers:{'content-type':'image/webp'}}))
  const recipe=await mapArtKey(reviewed)
  localStorage.setItem('/__workshop-art/'+encodeURIComponent(owner)+'/attempt/'+recipe,key)
  const storage=createMapStorage(owner)
  const saved=await storage.save({name:'QA · Плато перед посёлками',map:reviewed})
  document.querySelector('#qa-loading')?.remove()
  openMapEditor({ownerId:owner,mode:'load',id:saved.id,onClose:()=>report('Редактор закрыт. Нажмите «Начать проверку заново».')})
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin || event.source!==parent || event.data!=='qa-open-art')return
    document.querySelector<HTMLButtonElement>('[data-me="art"]')?.click()
  })
  let previous=''
  const observer=new MutationObserver(()=>{
    const status=document.querySelector('.me-art-view [role="status"]')?.textContent
    const accept=document.querySelector<HTMLButtonElement>('[data-me="art-accept"]')
    const message=status?status+' · принятие '+(accept?.disabled?'заблокировано':'доступно')+' · заблокированных API-запросов: '+blockedRequests:
      'Локальная карта готова. Нажмите «Открыть результат». API-запросов: '+blockedRequests
    if(message!==previous){previous=message;report(message)}
  })
  observer.observe(document.body,{subtree:true,childList:true,attributes:true})
  report('Локальная карта готова. Нажмите «Открыть результат».')
}catch(error){
  const message=error instanceof Error?error.message:String(error)
  document.body.textContent='QA error: '+message
  report('QA error: '+message)
}
