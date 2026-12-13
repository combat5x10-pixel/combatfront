import type {EnemyTuning} from '../../core/enemy-ai'
import type {CommanderMemory} from '../../core/commander-memory'
import type {AcademyOperational} from '../academy/domain'
import {DEFAULT_DECISION_MS,type Operation} from '../../../shared/operations.mjs'
import type { BrigadeOrder, BrigadeState } from './model'
import type { GridCell } from '../../core/types'
import { getMapDefinition } from '../../core/maps/catalog'
import { brigadeMapId } from './terrain'
import { canonicalIndex, worldToTactical,unprojectWorld } from './world'
import { insideDefense } from './defense'
export const OFFICERS=['Верес','Сокол','Лис','Буря','Кедр','Орион','Гранит','Вектор','Север']
export interface Doctrine extends Partial<EnemyTuning> {reservePercent:number;attackPercent:number}
export interface MapStroke {kind:'defend'|'reserve'|'attack';points:Array<{x:number;y:number}>}
export interface PlanMap {projection?:2;extent?:number;district:number;strokes:MapStroke[]}
export interface BriefingMessage {id:string;who:'commander'|'officer';text:string;at:number;map?:PlanMap}
export interface BriefingProfile {academy?:AcademyOperational;executionRevision?:2;operations?:Record<string,Operation>;memory?:CommanderMemory;officers?:Record<string,{name:string;avatar:number}>;standing?:Array<{id:string;thread:string;at:number;text:string}>;revision:1;group:Doctrine;personal:Record<string,Partial<Doctrine>>;plans:Record<string,Partial<Record<'defend'|'reserve'|'attack',BrigadeOrder>>>;chats:Record<string,BriefingMessage[]>}
export const emptyBriefing=():BriefingProfile=>({revision:1,group:{reservePercent:25,attackPercent:50},personal:{},plans:{},chats:{}})
export function effectiveDoctrine(profile:BriefingProfile,index:number):Doctrine{return {decisionMs:DEFAULT_DECISION_MS,...profile.group,...profile.personal[String(index)]}}
export function officerPlan(index:number):string {
 const map=getMapDefinition(brigadeMapId(index,9))
 const candidates=map.cells.map((cell,i)=>({cell,col:i%10,row:Math.floor(i/10)})).filter(p=>p.row>=11&&p.row<=15&&p.col>=1&&p.col<=8&&p.cell.layers.passable)
 candidates.sort((a,b)=>Number(b.cell.layers.cover==='strong')-Number(a.cell.layers.cover==='strong')||Number(b.cell.layers.cover==='light')-Number(a.cell.layers.cover==='light'))
 const cells=candidates.slice(0,3).map(p=>`${String.fromCharCode(65+p.col)}${p.row+1}`).join(', ')
 const blocked=map.cells.filter(c=>!c.layers.passable).length
 return `${OFFICERS[index]}, район ${String(index+1).padStart(2,'0')}. Предлагаю оборону в доступных укрытиях ${cells}, прикрытие базы и местный резерв. На карте ${blocked} непроходимых клеток. Красный рубеж ограничит продвижение; жёлтую задачу выполню выделенной группой, сохранив прикрытие. Уточните рубеж на карте.`
}
function mapOrders(map:PlanMap):Array<{index:number;order:BrigadeOrder}>{
 const result:Array<{index:number;order:BrigadeOrder}>=[]
 for(const stroke of map.strokes){
  const groups=new Map<number,GridCell[]>()
  for(const p of stroke.points){
   const worldPoint=map.projection===2?unprojectWorld(p,9,1,1):{x:p.x*(map.extent??1),y:p.y}
   if(map.district<0&&(worldPoint.x<.54||worldPoint.x>1))continue
   const index=map.district<0?Math.max(0,Math.min(8,Math.floor(p.y*9))):map.district
   const cell=map.district<0?worldToTactical(index,worldPoint):{col:Math.max(0,Math.min(9,Math.floor(p.x*10))),row:Math.max(0,Math.min(19,Math.floor(p.y*20)))}
   const path=groups.get(index)??[];if(!path.some(q=>q.col===cell.col&&q.row===cell.row))path.push(cell);groups.set(index,path)
  }
  for(const [index,path] of groups){if(!path.length)continue;let to=path.at(-1)!;const minX=Math.min(...path.map(p=>p.col)),maxX=Math.max(...path.map(p=>p.col)),minY=Math.min(...path.map(p=>p.row)),maxY=Math.max(...path.map(p=>p.row)),closed=path.length>3&&Math.hypot(to.col-path[0].col,to.row-path[0].row)<=2
   if(stroke.kind==='reserve'||stroke.kind==='attack'&&closed)to={col:Math.round((minX+maxX)/2),row:Math.round((minY+maxY)/2)}
   result.push({index,order:{kind:stroke.kind,from:path[0],to,path:path.slice(0,80),at:0,percent:50,...(stroke.kind==='reserve'?{amount:20,radius:Math.max(1,Math.min(5,Math.max(maxX-minX,maxY-minY)/2)),shape:'area' as const}:{shape:closed&&stroke.kind==='attack'?'area' as const:'line' as const})}})
  }
 }
 return result
}
export function applyBriefingMessage(profile:BriefingProfile,thread:string,text:string,map?:PlanMap):string {
 const normalized=text.toLowerCase(),changes:string[]=[]
 const target=thread==='group'?profile.group:(profile.personal[thread]??={})
 const reserve=normalized.match(/(?:резерв\w*|reserve)[^\d]{0,18}(\d{1,2})\s*%/u)
 const attack=normalized.match(/(?:атак\w*|наступ\w*)[^\d]{0,18}(25|50|75)\s*%/u)
 if(reserve){target.reservePercent=Math.max(10,Math.min(50,Number(reserve[1])));changes.push(`местный резерв ${target.reservePercent}%`)}
 if(attack){target.attackPercent=Number(attack[1]);changes.push(`на задачу атаки не более ${target.attackPercent}% батальона`)}
 if(/оборон|захист|осторож|аккуратно|не наступ/u.test(normalized))changes.push('сначала оборона и прикрытие базы; наступление только по жёлтому приказу')
 if(/отмен.*план|сброс.*план|скас.*план/u.test(normalized)){if(thread==='group')profile.plans={};else delete profile.plans[thread];changes.push('предбоевые линии отменены')}
 if(map){
  const orders=mapOrders(map).filter(v=>thread==='group'||v.index===Number(thread))
  for(const {index,order} of orders){
   const existing=profile.plans[String(index)]??={}
   const terrain=getMapDefinition(brigadeMapId(index,9))
   if(order.kind!=='defend'&&!terrain.cells[order.to.row*10+order.to.col].layers.passable){changes.push(`РО ${index+1}: цель на непроходимой клетке, не принята`);continue}
   if(order.kind==='attack'&&existing.defend&&!insideDefense(existing.defend,order.to,'blue')){changes.push(`РО ${index+1}: атака за красным рубежом не принята`);continue}
   existing[order.kind as 'defend'|'reserve'|'attack']=order
   changes.push(`РО ${index+1}: ${order.kind==='defend'?'красный предел обороны':order.kind==='reserve'?'сбор 20 ед. в зелёной зоне':'жёлтая цель атаки'}`)
  }
  if(!orders.length)changes.push('На рисунке нет указаний для этого чата. Общие планы отправляйте в штаб бригады.')
 }
 const acknowledgement=changes.length?`Принято: ${changes.join('; ')}. Установки применятся в следующем бою. `:''
 if(thread!=='group'&&(/план|местност|місцев|район|познаком|прив[еі]т/u.test(normalized)||!changes.length))return acknowledgement+officerPlan(Number(thread))+(changes.length?'':' Для изменения установок укажите «резерв 25%», «атака 50%» или используйте карту.')
 return acknowledgement||'Штаб на связи. Общий план: оборона, прикрытие баз, местный резерв. Можно задать «резерв 25%», «атака 50%», отправить карту или спросить у комбата план его района. Свободный текст сохраняется; неподтверждённые указания не меняют поведение.'
}
export function initializeBriefings(state:BrigadeState):void{
 for(const side of ['blue','red'] as const){
  const profile=state.config.briefings?.[side];if(!profile)continue
  state.sectors.forEach((sec,index)=>{
   const canonical=canonicalIndex(index,state.config.count);sec.doctrine??={};sec.doctrine[side]=effectiveDoctrine(profile,canonical)
   const operation=profile.operations?.[String(canonical)]
   if(operation){sec.operations??={};sec.operations[side]=structuredClone(operation);if(side==='red'){const p=sec.operations[side]!;p.rows=p.rows.map(r=>19-r);p.cells=p.cells.map(c=>({...c,row:19-c.row}));if(p.target)p.target.row=19-p.target.row}}
   for(const [kind,raw] of Object.entries(profile.plans[String(canonical)]??{})){
    if(!raw)continue
    const p=(c:GridCell)=>({col:c.col,row:side==='blue'?c.row:19-c.row})
    const to=p(raw.to),map=getMapDefinition(sec.game.match.mapId)
    if(kind!=='defend'&&(!map.cells[to.row*10+to.col].layers.passable||[...sec.game.blueBases,...sec.game.redBases].some(b=>b.x===to.col&&b.y===to.row))){state.notices.push({id:++state.sequence,side,sector:index,time:state.time,text:`Предбоевой ${kind==='reserve'?'сбор резерва':'приказ атаки'} РО-${index+1} не применён: цель недоступна с этой стороны. Укажите её на карте боя.`});continue}
    sec.orders[side][kind as 'defend'|'reserve'|'attack']={...raw,from:p(raw.from),to,path:raw.path?.map(p),at:state.time,percent:kind==='attack'?sec.doctrine[side]!.attackPercent:raw.percent}
   }
  })
 }
}
