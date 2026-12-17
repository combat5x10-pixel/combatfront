import {readFileSync,readdirSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {resolve,join,relative,sep} from 'node:path'
import {build} from 'esbuild'

// Builds one translation pack per screen group (TZ 2026-12-13, task 3):
//   core      lobby, sign-in and start-up errors; loaded before the first screen
//   battle    the rest of the core group: battle, replay, map texts, profile,
//             registry and anything not attributable; fetched in the background
//             after start-up and awaited by battle screens
//   brigade / academy / workshop / campaign   loaded with their screen
//   reports   report-localization.json and doctrine-library.json; loaded by report renderers only
// A catalog row is placed by finding its longest literal fragment in the code
// of each group. A row used by several groups is written to each of them; a
// row used by the start-up code always stays in core.
const root=resolve(import.meta.dirname,'..'),directory=join(root,'src/i18n/catalogs'),output=join(root,'src/i18n/generated')
export const LOCALE_PACKS=['core','battle','brigade','academy','workshop','campaign','reports']
const entries={
  core:['src/main.ts'],
  battle:['src/scenes/GameScene.ts','src/scenes/WaitingScene.ts','src/scenes/EndScene.ts','src/scenes/ReplayScene.ts','src/scenes/BattleRegistryScene.ts','src/scenes/ProfileScene.ts','src/scenes/MapBriefingScene.ts'],
  brigade:['src/scenes/BrigadeScene.ts','src/ui/brigadeMessenger.ts','src/ui/brigadeSetup.ts','src/ui/enemyMessenger.ts','src/game/brigade/briefing-store.ts','src/game/enemy/store.ts'],
  academy:['src/scenes/AcademyScene.ts','src/scenes/LegacyAcademyScene.ts','src/ui/institutionMessenger.ts','src/ui/serviceInvestigations.ts','src/game/tacticalInstructor.ts'],
  workshop:['src/ui/mapEditor.ts','src/ui/mapWorkshopBriefing.ts','src/ui/scenarioEditor.ts','src/game/mapArt.ts','src/game/workshopProjects.ts','src/game/workshopPlay.ts','src/ui/mapArtGuide.ts'],
  campaign:['src/scenes/CampaignScene.ts'],
}
// Server responses are shown on the screen of the feature that requested them.
const serverGroups=[
  [/^server\/(?:brigade|battle-radio|enemy-|messenger-|commander-|ai-context|staff-)/,'brigade'],
  [/^src\/game\/brigade\/terrain-authored\.json$/,'brigade'],
  [/^(?:server\/(?:academy|tactic|institution|service-|counterbattery)|shared\/(?:service-|commander-inquiry|academy))/,'academy'],
  [/^server\/(?:map-|workshop-)/,'workshop'],
  [/^server\/campaign-/,'campaign'],
]
const posix=path=>relative(root,path).split(sep).join('/')
const walk=path=>readdirSync(path,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(join(path,entry.name)):[join(path,entry.name)])

async function staticClosure(files){
  const result=await build({entryPoints:files.map(file=>join(root,file)),bundle:true,write:false,metafile:true,splitting:true,format:'esm',outdir:join(root,'.locale-closure'),absWorkingDir:root,logLevel:'silent',
    loader:{'.webp':'empty','.png':'empty','.woff':'empty','.ttf':'empty','.css':'empty'},define:{__CAMPAIGN_PREVIEW__:'false',__BUILD_INFO__:'{}'},alias:{'@core':join(root,'src/core')}})
  const inputs=result.metafile.inputs,seen=new Set(files),queue=[...files]
  while(queue.length)for(const item of inputs[queue.shift()]?.imports??[])if(item.kind==='import-statement'&&!seen.has(item.path)){seen.add(item.path);queue.push(item.path)}
  return [...seen].filter(file=>/\.(?:ts|mjs|json)$/.test(file)&&!file.includes('node_modules')&&!file.startsWith('src/i18n/'))
}

const groupOf=new Map()
for(const [group,files] of Object.entries(entries))for(const file of await staticClosure(files)){
  if(!groupOf.has(file))groupOf.set(file,new Set())
  groupOf.get(file).add(group)
}
const texts=Object.fromEntries(Object.keys(entries).map(group=>[group,'']))
// The start-up page markup (sign-in, install, orientation notice) is translated
// before any script group loads, so its texts belong to the core pack.
texts.core+=readFileSync(join(root,'index.html'),'utf8')+'\n'
for(const [file,groups] of groupOf){
  const text=readFileSync(join(root,file),'utf8')
  // Start-up code wins; otherwise every group that ships the module needs it.
  // Map data (cell labels, briefings) is shown in battle and map briefings,
  // not in the lobby, so data files of the start-up graph go to the battle pack.
  if(groups.has('core')&&file.endsWith('.json'))texts.battle+=text+'\n'
  else if(groups.has('core'))texts.core+=text+'\n'
  else for(const group of groups)texts[group]+=text+'\n'
}
for(const path of ['src','server','shared'].flatMap(name=>walk(join(root,name)))){
  const file=posix(path)
  if(!/\.(?:ts|mjs|json)$/.test(file)||file.startsWith('src/i18n/')||groupOf.has(file))continue
  const group=serverGroups.find(([pattern])=>pattern.test(file))?.[1]
  if(group)texts[group]+=readFileSync(path,'utf8')+'\n'
}
function packsFor(source,catalog){
  if(catalog==='report-localization.json'||catalog==='doctrine-library.json'||catalog==='ai-lessons.json')return ['reports']
  const fragment=source.split(/\{\d+\}/).map(part=>part.trim()).sort((a,b)=>b.length-a.length)[0]
  if(!fragment||fragment.length<3||texts.core.includes(fragment))return ['core']
  const groups=['battle','brigade','academy','workshop','campaign'].filter(group=>texts[group].includes(fragment))
  return groups.length?groups:['battle']
}

const catalogs={uk:{},en:{}},packs={}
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
    for(const pack of packsFor(source,name))(packs[pack]??=new Set()).add(source)
  }
}
rmSync(output,{recursive:true,force:true})
mkdirSync(output,{recursive:true})
const summary={}
// Rows are [source, translation, rank]; rank is the position in the complete
// sorted catalog, so packs merged in any order resolve ties as one catalog did.
const order=new Map(Object.keys(catalogs.uk).sort((a,b)=>a.localeCompare(b)).map((source,rank)=>[source,rank]))
for(const [locale,all] of Object.entries(catalogs))for(const pack of LOCALE_PACKS){
  const sources=[...(packs[pack]??[])].sort((a,b)=>order.get(a)-order.get(b))
  const json='['+sources.map(source=>JSON.stringify([source,all[source],order.get(source)])).join(',\n')+']\n'
  writeFileSync(join(output,`${locale}-${pack}.json`),json)
  summary[`${locale}-${pack}`]=Buffer.byteLength(json)
}
console.log(`Built ${Object.keys(catalogs.en).length} Ukrainian and English translations in ${LOCALE_PACKS.length} packs per language: ${JSON.stringify(summary)}`)
