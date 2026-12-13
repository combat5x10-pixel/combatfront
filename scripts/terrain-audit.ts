import { mkdirSync, writeFileSync } from 'node:fs'
import '../src/game/brigade/terrain'
import { MAP_CATALOG, getMapDefinition } from '../src/core/maps/catalog'
import { getCellMovementMultiplier,getDirectDamageTakenMultiplier,getArtilleryDamageTakenMultiplier,getConstructionTimeMultiplier,getFieldTraversalInfo,hasLineOfSight } from '../src/core/maps/terrain'
import { troopsToTier } from '../src/core/mechanics/mechanic1/unit-tier'
import { CONFIG } from '../src/core/mechanics/mechanic1/config'
import { groupProfile } from '../src/core/mechanics/mechanic1/terrain-experiment'
const maps=[...MAP_CATALOG,getMapDefinition('highlands-v1'),...Array.from({length:9},(_,i)=>getMapDefinition(`brigade-${i}` as 'brigade-0'))]
const range=(a:number[])=>[Math.min(...a),Math.max(...a)]
const round=(n:number)=>Math.round(n*1e6)/1e6
const rows=maps.map(map=>{
 const layerCounts:Record<string,Record<string,number>>={}
 const cells=map.cells.map((cell,i)=>{
  const col=i%10,row=Math.floor(i/10)
  for(const [layer,value] of Object.entries(cell.layers)){layerCounts[layer]??={};layerCounts[layer][String(value)]=(layerCounts[layer][String(value)]??0)+1}
  const inputs=[{col:col-1,row},{col:col+1,row},{col,row:row-1},{col,row:row+1}].filter(p=>p.col>=0&&p.col<10&&p.row>=0&&p.row<20)
  const traversals=inputs.map(from=>({from,normal:getFieldTraversalInfo(map.id,from,{col,row},20),small:getFieldTraversalInfo(map.id,from,{col,row},7)}))
  return {col,row,label:cell.label??cell.terrain??'',elevationM:cell.elevationM,layers:cell.layers,composition:cell.composition,effects:cell.effects,
   resolved:{movement:getCellMovementMultiplier(map.id,col,row),directDamage:getDirectDamageTakenMultiplier(map.id,col,row),artilleryDamage:getArtilleryDamageTakenMultiplier(map.id,col,row),construction:getConstructionTimeMultiplier(map.id,col,row)},approaches:traversals}
 })
 let changed=0,blockedBefore=0,blockedAfter=0,tested=0
 const examples:unknown[]=[]
 for(const from of cells)for(const to of cells){
  if(from===to||Math.hypot(from.col-to.col,from.row-to.row)>7)continue
  const a=hasLineOfSight(map.id,from,to,1),b=hasLineOfSight(map.id,from,to,2)
  tested++;if(!a)blockedBefore++;if(!b)blockedAfter++
  if(a!==b){changed++;if(examples.length<5)examples.push({from:{col:from.col,row:from.row},to:{col:to.col,row:to.row},visibleBefore:a,visibleAfter:b})}
 }
 return {id:map.id,name:map.name,revision:map.revision,retired:!!map.retired,cells:cells.length,passable:cells.filter(c=>c.layers.passable).length,
  elevationM:range(cells.map(c=>c.elevationM)),movement:range(cells.map(c=>c.resolved.movement)).map(round),directDamage:range(cells.map(c=>c.resolved.directDamage)).map(round),artilleryDamage:range(cells.map(c=>c.resolved.artilleryDamage)).map(round),layerCounts,
  edges:{total:map.edges.length,blocked:map.edges.filter(e=>!e.crossing).length,bridges:map.edges.filter(e=>e.crossing==='bridge').length,fords:map.edges.filter(e=>e.crossing==='ford').length,roadCrossings:map.edges.filter(e=>e.crossing==='crossing').length},
  lineOfSight:{tested,changed,blockedBefore,blockedAfter,examples},inventory:cells}
})
const thresholds=[19,20,21,49,50,51,74,75,76,99,100,101].map(troops=>({troops,tier:troopsToTier(troops),fireRange:groupProfile(troops).fireRange,observationRangeBeforeTerrain:troopsToTier(troops)+1,relayRangeBeforeTerrain:Math.max(2,troopsToTier(troops)+1),artilleryRaidDamage:CONFIG.artilleryRaidDamage[troopsToTier(troops)],concealment:groupProfile(troops).concealment}))
mkdirSync('docs/seven-specs',{recursive:true})
writeFileSync('docs/seven-specs/terrain-audit.json',JSON.stringify({asOf:'2026-10-18',baselineTerrainRules:1,implementedTerrainRules:2,coefficientsChanged:false,maps:rows,thresholds})+'\n')
writeFileSync('docs/seven-specs/terrain-inventory.md',`# Реестр местности — 18.10.2026\n\nПолучен из действующих модулей, не из старой таблицы. Полный поклеточный реестр (3000 клеток, подходы, эффекты, слои) — terrain-audit.json.\n\n| Карта | Ревизия | Проходимы | Высота, м | Прямой урон × | Арт. урон × | Изменённых лучей / проверено |\n|---|---:|---:|---|---|---|---|\n${rows.map(m=>`| ${m.id}${m.retired?' (архивная)':''} | ${m.revision} | ${m.passable}/200 | ${m.elevationM.join('–')} | ${m.directDamage.join('–')} | ${m.artilleryDamage.join('–')} | ${m.lineOfSight.changed}/${m.lineOfSight.tested} |`).join('\n')}\n\nПроверены направленные лучи до 7 клеток (максимальный актуальный обзор позиции с высотной поправкой). Изменение означает исправление геометрии интерполяции на косом луче; расположение препятствий и коэффициенты не менялись.\n\n| Бойцов | Огонь, клеток | Обзор до местности | Связь до местности | Коэффициент штурма орудия |\n|---:|---:|---:|---:|---:|\n${thresholds.map(t=>`| ${t.troops} | ${t.fireRange} | ${t.observationRangeBeforeTerrain} | ${t.relayRangeBeforeTerrain} | ${t.artilleryRaidDamage} |`).join('\n')}\n\nПорог 100 отсутствует. Границы 20/50/75 меняют tier, дальность огня/обзора/ретрансляции и коэффициент штурма орудия; базовый обычный прямой урон CONFIG.combatDamage не умножается на tier. Отдельно уже существующий порог малой группы — 7 включительно: укрытая группа скрыта, движение по трудной местности легче.\n`)
console.log(JSON.stringify({maps:rows.length,cells:rows.reduce((n,m)=>n+m.cells,0),rays:rows.reduce((n,m)=>n+m.lineOfSight.tested,0),changed:rows.reduce((n,m)=>n+m.lineOfSight.changed,0)}))
