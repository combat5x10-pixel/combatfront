import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'

const root=resolve(import.meta.dirname,'..'),directory=join(root,'src/i18n/catalogs')
const catalogs={uk:{},en:{}}
const placeholders=value=>[...value.matchAll(/\{\d+\}/g)].map(match=>match[0]).sort().join(',')
for(const name of readdirSync(directory).filter(name=>name.endsWith('.json')).sort()){
  const rows=JSON.parse(readFileSync(join(directory,name),'utf8'))
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==3||row.some(value=>typeof value!=='string'||!value.trim()))throw Error(`Invalid translation in ${name}`)
    const [source,uk,en]=row
    if(placeholders(source)!==placeholders(uk)||placeholders(source)!==placeholders(en))throw Error(`Translation parameters differ: ${name}: ${source}`)
    for(const [locale,text] of [['uk',uk],['en',en]]){
      const previous=catalogs[locale][source]
      if(previous&&previous!==text)throw Error(`Conflicting translation: ${source}`)
      catalogs[locale][source]=text
    }
  }
}
mkdirSync(join(root,'src/i18n/generated'),{recursive:true})
for(const [locale,entries] of Object.entries(catalogs))writeFileSync(join(root,`src/i18n/generated/${locale}.json`),JSON.stringify(Object.fromEntries(Object.entries(entries).sort(([a],[b])=>a.localeCompare(b))))+'\n')
console.log(`Built ${Object.keys(catalogs.en).length} Ukrainian and English translations`)
