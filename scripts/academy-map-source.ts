// Academy map tiers: two additional training maps and a closed holdout set,
// produced by the ordinary map constructor (createMap/applyTool/toMapDefinition)
// and committed to src/core/maps/academy-map-data.json. Regenerate only with a
// deliberate academy rules change: holdout maps must stay fixed between proofs.
import {createMap,applyTool,toMapDefinition,type EditorMap} from '../src/core/maps/mapWorkshop'
import {assessWorkshopPlayability} from '../src/core/maps/workshopDiagnostics'
import {deterministicHash} from '../src/core/deterministic'
import type {MapDefinition,MapId} from '../src/core/maps/types'

interface Recipe {id:MapId;name:string;base:string;seed:number;tier:'training'|'holdout';terrain:'open'|'forest'|'hilly'|'built'|'wetland'|'mixed';features:Array<{tool:string;density:number}>;settlements?:Array<{tool:string;col:number;row:number}>}
const RECIPES:Recipe[]=[
 {id:'academy-fields-v1',name:'Учебные поля',base:'fields',seed:0x41c0f1,tier:'training',terrain:'mixed',features:[{tool:'grove',density:.12},{tool:'crop',density:.1}],settlements:[{tool:'farmstead',col:2,row:9}]},
 {id:'academy-ridges-v1',name:'Учебные гряды',base:'hills',seed:0x41c0f2,tier:'training',terrain:'hilly',features:[{tool:'hill',density:.18},{tool:'scrub',density:.08}]},
 {id:'academy-steppe-v1',name:'Закрытая степь',base:'steppe',seed:0x5e0d01,tier:'holdout',terrain:'open',features:[{tool:'scrub',density:.04}]},
 {id:'academy-woodland-v1',name:'Закрытый лес',base:'woodland',seed:0x5e0d02,tier:'holdout',terrain:'forest',features:[{tool:'wood',density:.3},{tool:'grove',density:.1}]},
 {id:'academy-uplands-v1',name:'Закрытые высоты',base:'hills',seed:0x5e0d03,tier:'holdout',terrain:'hilly',features:[{tool:'hill',density:.25},{tool:'gully',density:.08},{tool:'boulder',density:.06}]},
 {id:'academy-township-v1',name:'Закрытый посёлок',base:'fields',seed:0x5e0d04,tier:'holdout',terrain:'built',features:[{tool:'ruin',density:.05}],settlements:[{tool:'village',col:3,row:8},{tool:'town',col:6,row:11},{tool:'hamlet',col:1,row:13}]},
 {id:'academy-marsh-v1',name:'Закрытая пойма',base:'forest-steppe',seed:0x5e0d05,tier:'holdout',terrain:'wetland',features:[{tool:'marsh',density:.22},{tool:'pond',density:.06},{tool:'scrub',density:.12}]},
]
// Bases, artillery rows and their approaches stay untouched (rows 0-3, 16-19).
const field=Array.from({length:200},(_,i)=>i).filter(i=>{const row=Math.floor(i/10);return row>=5&&row<=14})
function build(recipe:Recipe):MapDefinition{
 let map:EditorMap=createMap(recipe.base,recipe.seed)
 for(const feature of recipe.features){
  const cells=field.filter(i=>deterministicHash(recipe.seed,feature.tool,i)%1000<feature.density*1000)
  map=applyTool(map,feature.tool,cells,false)
 }
 for(const s of recipe.settlements??[])map=applyTool(map,s.tool,[s.row*10+s.col])
 const definition={...toMapDefinition(map,recipe.id,recipe.name),description:`${recipe.tier==='holdout'?'Закрытый тест':'Обучение'} Академии · ${recipe.terrain}`}
 const issues=assessWorkshopPlayability(definition).issues
 if(issues.length)throw new Error(`${recipe.id}: ${issues.map(i=>i.label).join('; ')}`)
 return definition
}
export const ACADEMY_MAPS=RECIPES.map(recipe=>({tier:recipe.tier,terrain:recipe.terrain,map:build(recipe)}))
