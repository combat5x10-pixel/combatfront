export type GameLocale = 'ru' | 'uk' | 'en'
export const LOCALE_CHANGED = 'combat:locale-changed'
export const LOCALE_STORAGE_KEY = 'combat:language'
// Resolve browser assets only when a pack is requested. Shared presentation
// helpers are also imported by the Worker, where import.meta.url is absent.
function languageUrl(language:'uk'|'en'):string {
  return language==='uk'
    ? new URL('./generated/uk.json', import.meta.url).href
    : new URL('./generated/en.json', import.meta.url).href
}
const tags: Record<GameLocale,string> = {ru:'ru-RU',uk:'uk-UA',en:'en-US'}
const canonical = (value:string) => value.replace(/\s+/gu,' ').trim()
const words = (value:string) => value.toLocaleLowerCase().match(/[\p{L}]+/gu) ?? []
interface Pattern {pieces:string[]; keys:string[]; target:string; weight:number}
interface Catalog {exact:Map<string,string>; folded:Map<string,string>; patterns:Map<string,Pattern[]>; cache:Map<string,string>}
const catalogs = new Map<GameLocale,Catalog>()
const loading = new Map<GameLocale,Promise<void>>()
let locale:GameLocale='ru'
let revision=0
let explicitSelection=false
const renderedSources=new Map<string,string>()
export function canonicalText(rendered:string):string{return renderedSources.get(rendered)??rendered}
const pluralForms=new Map<string,readonly [string,string,string]>()
export function registerPluralForms(one:string,few:string,many:string):void {
  const forms=[one,few,many] as const
  for(const form of forms)pluralForms.set(canonical(form),forms)
}

export function normalizeLocale(value:unknown):GameLocale|null {
  if(typeof value!=='string')return null
  const code=value.toLowerCase().split(/[-_]/)[0]
  return code==='ru'||code==='uk'||code==='en'?code:code==='ua'?'uk':null
}
export function getLocale():GameLocale{return locale}
/** Whether a whole source message is catalogued, independently of the current
 * render language. Used by generated prose to prefer exact sentences over
 * broad templates after punctuation has been stripped. */
export function isCatalogMessage(source:string):boolean{
 const key=canonical(source)
 return [...catalogs.values()].some(catalog=>catalog.exact.has(key))
}
export function catalogMessageWeight(source:string):number{
 const key=canonical(source)
 let weight=0
 for(const catalog of catalogs.values()){
  if(catalog.exact.has(key))return Number.MAX_SAFE_INTEGER
  const candidates=new Set<Pattern>()
  for(const word of words(key))for(const pattern of catalog.patterns.get(word)??[])candidates.add(pattern)
  for(const pattern of candidates)if(pattern.weight>weight&&matchPattern(pattern,key))weight=pattern.weight
 }
 return weight
}
/** A catalogued multi-sentence template must stay intact. A generic wrapper
 * such as “{0} because {1}.” is not evidence that an entire paragraph matches. */
export function isCatalogParagraph(source:string):boolean{
 const key=canonical(source)
 for(const catalog of catalogs.values()){
  const candidates=new Set<Pattern>()
  for(const word of words(key))for(const pattern of catalog.patterns.get(word)??[])candidates.add(pattern)
  for(const pattern of [...candidates].sort((a,b)=>b.weight-a.weight)){
   const values=matchPattern(pattern,key)
   if(!values)continue
   if(pattern.pieces.some(piece=>/[.!?]\s+\p{Lu}/u.test(piece))
     &&![...values.values()].some(value=>/[.!?]\s+\p{Lu}/u.test(value)))return true
   break
  }
 }
 return false
}
export function localeTag():string{return tags[locale]}
export function hasStoredLocale():boolean {
  if(explicitSelection)return true
  try{return !!normalizeLocale(localStorage.getItem(LOCALE_STORAGE_KEY))}catch{return false}
}

/** Catalogs describe presentation only. Canonical saves, commands and AI IDs
 * remain in their original form, irrespective of the selected language. */
export function registerLocaleCatalog(language:GameLocale,entries:Record<string,string>):void {
  const exact=new Map<string,string>(),folded=new Map<string,string>(),patterns=new Map<string,Pattern[]>()
  for(const [source,target] of Object.entries(entries)) {
    if(typeof target!=='string'||!target)continue
    let key=canonical(source),patternTarget=target
    exact.set(key,target);folded.set(key.toLocaleLowerCase(),target)
    // Adjacent dynamic fragments have no recoverable boundary. When the
    // translation preserves their order, treat them as one unchanged value.
    key=key.replace(/(?:\{\d+\}){2,}/g,group=>{
      const tokens=group.match(/\{\d+\}/g)!
      if(!patternTarget.includes(group)||tokens.some(token=>key.split(token).length!==2))return group
      patternTarget=patternTarget.replace(group,tokens[0])
      return tokens[0]
    })
    const tokens=[...key.matchAll(/\{(\d+)\}/g)]
    if(!tokens.length||tokens.length>20)continue
    const literal=key.replace(/\{\d+\}/g,' ')
    const anchor=words(literal).sort((a,b)=>b.length-a.length)[0]
    if(!anchor)continue
    let cursor=0;const keys:string[]=[],pieces:string[]=[]
    for(const token of tokens){pieces.push(key.slice(cursor,token.index));keys.push(token[1]);cursor=token.index!+token[0].length}
    pieces.push(key.slice(cursor))
    // Adjacent unknown values cannot be separated reliably after rendering.
    if(pieces.slice(1,-1).some(piece=>!piece))continue
    const pattern={pieces,keys,target:patternTarget,weight:literal.length}
    const list=patterns.get(anchor)??[];list.push(pattern);patterns.set(anchor,list)
  }
  for(const list of patterns.values())list.sort((a,b)=>b.weight-a.weight)
  catalogs.set(language,{exact,folded,patterns,cache:new Map()})
}

async function loadLocale(language:GameLocale):Promise<void>{
  if(language==='ru'||catalogs.has(language))return
  const pending=loading.get(language);if(pending)return pending
  const request=(async()=>{
    const response=await fetch(languageUrl(language))
    if(!response.ok)throw Error('Language pack could not be loaded')
    const data:unknown=await response.json()
    if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid language pack')
    registerLocaleCatalog(language,data as Record<string,string>)
  })()
  loading.set(language,request)
  try{await request}finally{loading.delete(language)}
}

export async function setLocale(language:GameLocale,options:{persist?:boolean}={}):Promise<void>{
  const normalized=normalizeLocale(language);if(!normalized)throw Error('Unsupported game language')
  const request=++revision
  if(options.persist!==false)explicitSelection=true
  await loadLocale(normalized)
  if(request!==revision)return
  locale=normalized
  if(options.persist!==false){try{localStorage.setItem(LOCALE_STORAGE_KEY,locale)}catch{/* The session preference still works without storage. */}}
  if(typeof document!=='undefined')document.documentElement.lang=locale
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(LOCALE_CHANGED,{detail:{locale}}))
}

export async function initializeLocale():Promise<void>{
  let initial:GameLocale|null=null
  try{initial=normalizeLocale(localStorage.getItem(LOCALE_STORAGE_KEY))}catch{}
  if(!initial&&typeof navigator!=='undefined')initial=navigator.languages?.map(normalizeLocale).find((value):value is GameLocale=>!!value)??null
  try{await setLocale(initial??'ru',{persist:false})}catch{await setLocale('ru',{persist:false})}
  if(typeof window!=='undefined')window.addEventListener('storage',event=>{
    if(event.key===LOCALE_STORAGE_KEY){const next=normalizeLocale(event.newValue);if(next)void setLocale(next,{persist:false}).catch(()=>{})}
  })
}

/** Translate a single presentation string, including source templates whose
 * interpolated values have already been formatted by an existing renderer. */
export function translate(source:string,language:GameLocale,depth=0,count?:number):string {
  if(language==='ru'||!source)return source
  const catalog=catalogs.get(language);if(!catalog)return source
  const key=canonical(source);if(!key)return source
  const forms=pluralForms.get(key)
  if(language==='en'&&count!==undefined&&forms)return translate(Math.abs(count)===1?forms[0]:forms[2],language,depth+1)
  const direct=catalog.exact.get(key)
  if(direct!==undefined)return source.slice(0,source.indexOf(source.trimStart()))+direct+source.slice(source.trimEnd().length)
  if(key===key.toLocaleUpperCase()&&catalog.folded.has(key.toLocaleLowerCase()))return catalog.folded.get(key.toLocaleLowerCase())!.toLocaleUpperCase(tags[language])
  // The recursion budget limits template parsing, not an already known leaf.
  if(depth>5)return source
  if(!/[\u0400-\u04ff]/u.test(source))return source
  const cacheKey=`${depth}:${count??''}:${source}`
  const cached=catalog.cache.get(cacheKey);if(cached!==undefined)return cached
  let result=source
  const candidates=new Set<Pattern>()
  for(const word of words(key))for(const pattern of catalog.patterns.get(word)??[])candidates.add(pattern)
  for(const pattern of [...candidates].sort((a,b)=>b.weight-a.weight)){
    const values=matchPattern(pattern,key);if(!values)continue
    result=pattern.target.replace(/\{(\d+)\}/g,(_,name:string)=>{
      const position=pattern.keys.indexOf(name),previous=values.get(pattern.keys[position-1])
      const quantity=previous!==undefined&&/^[-+]?\d+(?:[.,]\d+)?$/.test(previous.trim())?Number(previous.replace(',','.')):undefined
      return translate(values.get(name)??'',language,depth+1,quantity)
    })
    // Matching uses a trimmed canonical key; interpolated fragments can carry
    // the only space between words in the outer sentence. Preserve that space
    // just as exact catalog matches do.
    result=source.slice(0,source.indexOf(source.trimStart()))+result+source.slice(source.trimEnd().length)
    break
  }
  // Existing renderers join independent fields with these separators. Keep
  // their structure and translate each field, never individual unknown words.
  if(result===source&&/[\n]| · | — | \| /u.test(source)){
    result=source.split(/(\n+| · | — | \| )/u).map(part=>translate(part,language,depth+1)).join('')
  }
  if(result===source){
    const prefixed=source.match(/^([\p{N}\p{S}\p{P}\s]+)([\p{L}][\s\S]*)$/u)
    if(prefixed){const quantity=prefixed[1].match(/[-+]?\d+(?:[.,]\d+)?/);result=prefixed[1]+translate(prefixed[2],language,depth+1,quantity?Number(quantity[0].replace(',','.')):undefined)}
  }
  if(catalog.cache.size>=2048)catalog.cache.clear()
  catalog.cache.set(cacheKey,result)
  return result
}
function matchPattern(pattern:Pattern,text:string):Map<string,string>|null {
  if(!text.startsWith(pattern.pieces[0]))return null
  let position=pattern.pieces[0].length
  const values=new Map<string,string>()
  for(let i=0;i<pattern.keys.length;i++){
    const next=pattern.pieces[i+1],last=i===pattern.keys.length-1
    const end=last?text.length-next.length:text.indexOf(next,position)
    if(end<position||!text.startsWith(next,end))return null
    values.set(pattern.keys[i],text.slice(position,end));position=end+next.length
  }
  return position===text.length?values:null
}
export function t(source:string):string{
  const result=translate(source,locale)
  if(result!==source){if(renderedSources.size>=4096)renderedSources.clear();renderedSources.set(result,source)}
  return result
}
