import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerLocaleCatalog,setLocale,t} from '../src/i18n'
import {pluralRu} from '../src/ui/commandUi'
import {appLocaleMetadata,installLocaleMetadata} from '../src/ui/localeMetadata'

registerLocaleCatalog('en',{'жизнь':'life','жизни':'lives','жизней':'lives'})
registerLocaleCatalog('uk',{'жизнь':'життя','жизни':'життя','жизней':'життів'})

test('English 21 and 101 use plural while Ukrainian and Russian retain their own count forms',async()=>{
 const canonical=(count:number)=>`${count} ${pluralRu(count,'жизнь','жизни','жизней')}`
 const lives=(count:number)=>t(canonical(count))
 await setLocale('en',{persist:false})
 assert.equal(canonical(21),'21 жизнь','composed source text stays canonical for future language switches')
 assert.deepEqual([0,1,2,11,21,101,1.5].map(lives),['0 lives','1 life','2 lives','11 lives','21 lives','101 lives','1.5 lives'])
 await setLocale('uk',{persist:false})
 assert.deepEqual([0,1,2,11,21,101].map(lives),['0 життів','1 життя','2 життя','11 життів','21 життя','101 життя'])
 await setLocale('ru',{persist:false})
 assert.deepEqual([0,1,2,11,21,101].map(lives),['0 жизней','1 жизнь','2 жизни','11 жизней','21 жизнь','101 жизнь'])
})

test('document and installation metadata follow live language switches without restarting the game',async t=>{
 const previousDocument=Object.getOwnPropertyDescriptor(globalThis,'document')
 const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window')
 const attributes=new Map<string,string>()
 const nodes=new Map(['meta[name="apple-mobile-web-app-title"]','link[rel="manifest"]'].map(selector=>[selector,{setAttribute:(name:string,value:string)=>attributes.set(selector+':'+name,value)}]))
 const document={title:'',documentElement:{lang:'ru'},querySelector:(selector:string)=>nodes.get(selector)??null}
 Object.defineProperty(globalThis,'document',{configurable:true,value:document})
 Object.defineProperty(globalThis,'window',{configurable:true,value:new EventTarget()})
 t.after(()=>{
  if(previousDocument)Object.defineProperty(globalThis,'document',previousDocument);else delete (globalThis as any).document
  if(previousWindow)Object.defineProperty(globalThis,'window',previousWindow);else delete (globalThis as any).window
 })
 installLocaleMetadata()
 for(const locale of ['uk','en','ru'] as const){
  await setLocale(locale,{persist:false})
  const expected=appLocaleMetadata(locale)
  assert.equal(document.title,expected.title)
  assert.equal(document.documentElement.lang,locale)
  assert.equal(attributes.get('meta[name="apple-mobile-web-app-title"]:content'),expected.shortName)
  assert.equal(attributes.get('link[rel="manifest"]:href'),expected.manifest)
 }
})

test('all translated PWA manifests preserve the same application identity, start URL and icons',()=>{
 const original=JSON.parse(readFileSync('public/manifest.json','utf8'))
 for(const locale of ['ru','uk','en'] as const){
  const metadata=appLocaleMetadata(locale)
  const manifest=JSON.parse(readFileSync('public'+metadata.manifest,'utf8'))
  assert.equal(manifest.lang,locale)
  assert.equal(manifest.name,metadata.title)
  assert.equal(manifest.short_name,metadata.shortName)
  for(const field of ['id','start_url','scope','display','orientation','icons'])assert.deepEqual(manifest[field],original[field],field)
 }
})
