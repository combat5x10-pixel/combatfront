import test from 'node:test'
import assert from 'node:assert/strict'
import {bindGameInstallVisibility,createInstallController,isInstalledDisplay,installPlatform,installHelpContent,type BeforeInstallPromptEvent,type InstallHelp} from '../src/ui/pwaPrompt'

const event=(prompt:()=>Promise<void>,userChoice:BeforeInstallPromptEvent['userChoice'])=>Object.assign(new Event('beforeinstallprompt',{cancelable:true}),{prompt,userChoice}) as BeforeInstallPromptEvent

test('capturing an install opportunity never opens UI, and manual dismissal is quiet and one-shot',async()=>{
 const help:InstallHelp[]=[],controller=createInstallController({standalone:()=>false,platform:()=> 'android',showHelp:kind=>help.push(kind)})
 let calls=0
 const opportunity=event(async()=>{calls++},Promise.resolve({outcome:'dismissed'}))
 controller.capture(opportunity)
 assert.equal(opportunity.defaultPrevented,true);assert.equal(calls,0);assert.deepEqual(help,[])
 await controller.request();assert.equal(calls,1);assert.deepEqual(help,[])
 await controller.request();assert.equal(calls,1);assert.deepEqual(help,['android'])
})

test('rapid taps and appinstalled during native prompt cannot reuse or lose the captured event',async()=>{
 let finish!:()=>void,calls=0
 const pending=new Promise<void>(resolve=>{finish=resolve}),help:InstallHelp[]=[]
 const controller=createInstallController({standalone:()=>false,platform:()=> 'android',showHelp:kind=>help.push(kind)})
 controller.capture(event(()=>{calls++;return pending},Promise.resolve({outcome:'accepted'})))
 const first=controller.request();await controller.request();assert.equal(calls,1)
 controller.appInstalled();finish();await first
 assert.deepEqual(help,[])
 await controller.request();assert.deepEqual(help,['installed'])
})

test('missing or rejected native prompts offer explicit platform help, and installed display never prompts',async()=>{
 for(const platform of ['ios','android','desktop'] as const){
  const help:InstallHelp[]=[],controller=createInstallController({standalone:()=>false,platform:()=>platform,showHelp:kind=>help.push(kind)})
  await controller.request();assert.deepEqual(help,[platform])
  controller.capture(event(async()=>{throw Error('Unavailable')},Promise.resolve({outcome:'dismissed'})))
  await controller.request();assert.deepEqual(help,[platform,platform])
 }
 const help:InstallHelp[]=[],controller=createInstallController({standalone:()=>true,platform:()=> 'ios',showHelp:kind=>help.push(kind)})
 controller.capture(event(async()=>assert.fail('standalone must not invoke a prompt'),Promise.resolve({outcome:'accepted'})))
 await controller.request();assert.deepEqual(help,['installed'])
})

test('iPhone and desktop-mode iPad get manual Share instructions while Android gets browser installation',()=>{
 assert.equal(installPlatform('iPhone','iPhone',5),'ios')
 assert.equal(installPlatform('Mozilla Macintosh','MacIntel',5),'ios')
 assert.equal(installPlatform('Mozilla Macintosh','MacIntel',0),'desktop')
 assert.equal(installPlatform('Android','Linux',5),'android')
 assert.match(installHelpContent('ios').steps.join(' '),/Поделиться.*На экран.*Добавить/)
 assert.match(installHelpContent('android').steps.join(' '),/Установить и создать ярлык/)
 assert.deepEqual(installHelpContent('installed').steps,[])
})

test('install status subscriptions stay visible for instructions or dismissal and hide after confirmed acceptance',async()=>{
 const help:InstallHelp[]=[],states:boolean[]=[],life=new AbortController()
 const controller=createInstallController({standalone:()=>false,platform:()=> 'ios',showHelp:kind=>help.push(kind)})
 controller.subscribe(installed=>states.push(installed),life.signal)
 await controller.request()
 controller.capture(event(async()=>{},Promise.resolve({outcome:'dismissed'})))
 await controller.request()
 assert.deepEqual(states,[false]);assert.deepEqual(help,['ios'])
 controller.capture(event(async()=>{},Promise.resolve({outcome:'accepted'})))
 await controller.request()
 assert.equal(controller.isInstalled(),true);assert.deepEqual(states,[false,true])
 life.abort();controller.refresh();assert.deepEqual(states,[false,true])
})

test('confirmed app launch remains installed through fullscreen transitions and new lobby mounts',()=>{
 let standalone=true
 const states:boolean[]=[],life=new AbortController()
 const controller=createInstallController({standalone:()=>standalone,platform:()=> 'android',showHelp:()=>assert.fail('never open UI')})
 controller.subscribe(installed=>states.push(installed),life.signal)
 standalone=false;controller.refresh()
 assert.deepEqual(states,[true,true]);assert.equal(controller.isInstalled(),true)
 life.abort()
 const nextLife=new AbortController(),next:boolean[]=[]
 controller.subscribe(installed=>next.push(installed),nextLife.signal)
 assert.deepEqual(next,[true]);nextLife.abort()
})

test('lobby install controls hide in iOS and installed display modes, react to installation and release with their scene',t=>{
 const descriptors=new Map(['window','document','navigator'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
 class Media extends EventTarget {matches=false;set(value:boolean){this.matches=value;this.dispatchEvent(new Event('change'))}}
 const media=new Map<string,Media>()
 const win=Object.assign(new EventTarget(),{matchMedia:(query:string)=>{if(!media.has(query))media.set(query,new Media());return media.get(query)!}})
 const doc=Object.assign(new EventTarget(),{title:'',fullscreenElement:null as object|null,querySelector:()=>null})
 const nav={standalone:false,userAgent:'iPhone',platform:'iPhone',maxTouchPoints:5}
 for(const [key,value] of Object.entries({window:win,document:doc,navigator:nav}))Object.defineProperty(globalThis,key,{configurable:true,value})
 t.after(()=>{for(const [key,descriptor] of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete (globalThis as any)[key]}})
 // Check the actual browser predicate before latching a confirmed app launch.
 assert.equal(isInstalledDisplay(),false)
 doc.fullscreenElement={};win.matchMedia('(display-mode: fullscreen)').set(true)
 assert.equal(isInstalledDisplay(),false)
 // Our installed manifest uses fullscreen without a fullscreen DOM element.
 doc.fullscreenElement=null
 assert.equal(isInstalledDisplay(),true)
 media.get('(display-mode: fullscreen)')!.set(false)
 assert.equal(isInstalledDisplay(),false)
 for(const mode of ['standalone','minimal-ui']){
  win.matchMedia(`(display-mode: ${mode})`).set(true);assert.equal(isInstalledDisplay(),true)
  win.matchMedia(`(display-mode: ${mode})`).set(false);assert.equal(isInstalledDisplay(),false)
 }
 const control=()=>({hidden:false,style:{display:''}} as HTMLElement)
 const first=control(),firstLife=new AbortController()
 bindGameInstallVisibility(first,firstLife.signal)
 assert.equal(first.hidden,false);assert.equal(first.style.display,'')
 // Entering fullscreen through the battle's fullscreen button is not install.
 doc.fullscreenElement={};media.get('(display-mode: fullscreen)')!.set(true)
 assert.equal(first.hidden,false)
 media.get('(display-mode: fullscreen)')!.set(false);doc.fullscreenElement=null
 // iOS home-screen launch uses navigator.standalone, without an install event.
 nav.standalone=true;win.dispatchEvent(new Event('pageshow'))
 assert.equal(first.hidden,true);assert.equal(first.style.display,'none')
 const second=control(),secondLife=new AbortController()
 bindGameInstallVisibility(second,secondLife.signal)
 assert.equal(second.hidden,true)
 firstLife.abort();first.hidden=false;first.style.display='';nav.standalone=false;win.dispatchEvent(new Event('pageshow'))
 assert.equal(first.hidden,false);assert.equal(first.style.display,'');assert.equal(second.hidden,true)
 win.dispatchEvent(new Event('appinstalled'))
 assert.equal(second.hidden,true);assert.equal(second.style.display,'none')
 secondLife.abort()
 const next=control(),nextLife=new AbortController()
 bindGameInstallVisibility(next,nextLife.signal)
 assert.equal(next.hidden,true);nextLife.abort()
})
