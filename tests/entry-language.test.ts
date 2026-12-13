import test from 'node:test'
import assert from 'node:assert/strict'
import {bindLanguageSelector} from '../src/ui/commandUi'
import {registerLocaleCatalog,setLocale,getLocale} from '../src/i18n'

class Select extends EventTarget {
  value='ru';title='';disabled=false
  attributes=new Map<string,string>()
  setAttribute(name:string,value:string){this.attributes.set(name,value)}
  removeAttribute(name:string){this.attributes.delete(name)}
}

test('entry and lobby language controls share the preference before authentication and clean up listeners',async t=>{
 const windowDescriptor=Object.getOwnPropertyDescriptor(globalThis,'window'),documentDescriptor=Object.getOwnPropertyDescriptor(globalThis,'document')
 Object.defineProperty(globalThis,'window',{configurable:true,value:new EventTarget()})
 Object.defineProperty(globalThis,'document',{configurable:true,value:{documentElement:{lang:'ru'}}})
 t.after(()=>{
  if(windowDescriptor)Object.defineProperty(globalThis,'window',windowDescriptor);else delete (globalThis as any).window
  if(documentDescriptor)Object.defineProperty(globalThis,'document',documentDescriptor);else delete (globalThis as any).document
 })
 registerLocaleCatalog('en',{'Язык игры':'Game language'})
 registerLocaleCatalog('uk',{'Язык игры':'Мова гри'})
 await setLocale('ru',{persist:false})
 const entry=new Select(),lobby=new Select(),entryLife=new AbortController(),lobbyLife=new AbortController()
 bindLanguageSelector(entry as unknown as HTMLSelectElement,entryLife.signal)
 bindLanguageSelector(lobby as unknown as HTMLSelectElement,lobbyLife.signal)
 for(const language of ['uk','en','ru']){
  entry.value=language;entry.dispatchEvent(new Event('change'))
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.equal(getLocale(),language)
  assert.equal(lobby.value,language)
  assert.equal(entry.disabled,false)
  assert.equal(entry.attributes.has('aria-busy'),false)
 }
 entryLife.abort();await setLocale('en',{persist:false})
 assert.equal(entry.value,'ru');assert.equal(lobby.value,'en')
 lobbyLife.abort();await setLocale('ru',{persist:false})
})
