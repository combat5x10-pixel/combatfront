import { concealedSmallGroup, updateFieldIntel } from '../../core/mechanics/mechanic1/terrain-experiment'
import type { Side, GridCell, PlayerAction } from '../../core/types'
import type { GameState } from '../../core/mechanics/mechanic1/game-types'
import { deployTroops, isGroundPositionInContact } from '../../core/mechanics/mechanic1/update'
import { observeTroops } from '../../core/mechanics/mechanic1/troop-events'
import { getMapCell, getConstructionTimeMultiplier } from '../../core/maps/terrain'
import { findPath } from '../../core/maps/pathfinding'
import { troopsToTier } from '../../core/mechanics/mechanic1/unit-tier'
import { taggedTransferAllocations } from './tagged-transfer'
import { CONFIG } from '../../core/mechanics/mechanic1/config'
import { advanceBaseSupply, baseSupplyStatus, supplyObstructions } from '../../core/mechanics/mechanic1/base-supply'

export interface Point {x:number;y:number}
export interface TransferTask {
 id:number; side:Side; sector:number; kind:'withdraw'|'transfer'; target:number
 /** Only this task's actual selected survivors, partitioned among physical entities. */
 cohort:Record<string,number>; amount:number; exit?:GridCell; entry?:GridCell
 /** Assembly consumed only on first actual departure, including after a saved-game restore. */
 assembly?:{sector:number;id:number}
 convoyId?:number; paused?:boolean; waiting?:'contact'|'route'|'entry'|'arrival'
}
export interface RoadConvoy {
 id:number;side:Side;from:number;to:number;amount:number;elapsed:number;duration:number
 kind:'reinforce'|'withdraw'|'rear'|'neighbor';final?:number;entry?:GridCell
 taskId?:number;route?:Point[];paused?:boolean;exit?:GridCell;routeScale?:Point
 /** Arrival is a physical queue; remaining amount stays in transit until supplied. */
 waiting?:'route'|'entry'|'supply'|'capacity';arrivedAt?:number;delivered?:number
 /** Fixed batch size and fractional throughput survive pauses and reconnection. */
 intake?:{size:number;credit:number;at:number}
 position?:Point;routeBlocked?:boolean
}
interface SectorLike {game:GameState;orders:Record<Side,{reserve?:{to:GridCell;radius?:number;assemblyId?:number}}>;logistics?:unknown}
export interface LogisticsState {
 config:{count:number;logisticsRules?:1;reserveIntakeRules?:1};time:number;sequence:number;sectors:SectorLike[]
 reserve:Record<Side,number[]>;convoys:RoadConvoy[];transfers?:TransferTask[]
 notices:Array<{id:number;side:Side;sector:number;text:string;time:number}>
 logisticsIntents?:Record<string,string>
 logisticsArrivals?:LogisticsArrival[]
}
export interface LogisticsArrival {sequence:number;convoyId:number;amount:number;time:number;sector:number;side:Side;kind:RoadConvoy['kind']}
export interface LogisticsOptions {
 /** Production provides the actual shared atlas road graph. Default coordinates are test scaffolding. */
 rearPoint?:(sector:number,side:Side)=>Point
 fieldPoint?:(sector:number,cell:GridCell,side:Side)=>Point
 basePoint?:(sector:number,side:Side)=>Point
 routeScale?:Point
 route?:(from:Point,to:Point,context:{kind:RoadConvoy['kind'];side:Side;from:number;to:number})=>Point[]
 duration?:(route:Point[],kind:RoadConvoy['kind'])=>number
 pairedGate?:(s:LogisticsState,from:number,to:number,side:Side)=>{exit:GridCell;entry:GridCell}|null
 rearGate?:(s:LogisticsState,sector:number,side:Side)=>GridCell|null
}
const EPS=1e-7
const currentRules=(s:LogisticsState)=>s.config.logisticsRules===1
export interface TransferSelection {amount?:number;percent?:number;requestId?:string}
function selectedAmount(total:number,selection?:TransferSelection):number|null {
 if(selection?.amount!==undefined&&selection.percent!==undefined)return null
 const percent=selection?.percent??100
 if(!Number.isInteger(percent)||percent<1||percent>100)return null
 const amount=selection?.amount??Math.floor(total*percent/100+EPS)
 return Number.isInteger(amount)&&amount>=1&&amount<=Math.floor(total+EPS)?amount:null
}
function intentState(s:LogisticsState,side:Side,selection:TransferSelection|undefined,signature:string):'new'|'duplicate'|'invalid' {
 if(!selection?.requestId)return 'new'
 if(!/^[a-zA-Z0-9:_-]{8,96}$/.test(selection.requestId))return 'invalid'
 const old=s.logisticsIntents?.[`${side}:${selection.requestId}`]
 return old===undefined?'new':old===signature?'duplicate':'invalid'
}
function rememberIntent(s:LogisticsState,side:Side,selection:TransferSelection|undefined,signature:string):void {
 if(!selection?.requestId)return
 s.logisticsIntents??={};s.logisticsIntents[`${side}:${selection.requestId}`]=signature
 // Network commands also have their persistent request-id ledger in D1.
 const keys=Object.keys(s.logisticsIntents);for(const key of keys.slice(0,Math.max(0,keys.length-256)))delete s.logisticsIntents[key]
}
const tasks=(s:LogisticsState)=>s.transfers??(s.transfers=[])
const bases=(g:GameState,side:Side)=>side==='blue'?g.blueBases:g.redBases
const field=(g:GameState,side:Side)=>[...bases(g,side),...g.outposts.filter(p=>p.side===side),...g.columns.filter(p=>p.side===side&&!p.arrived)]
const note=(s:LogisticsState,side:Side,sector:number,text:string)=>{s.notices.push({id:++s.sequence,side,sector,text,time:s.time});s.notices=s.notices.slice(-45)}
const validSector=(s:LogisticsState,n:number)=>Number.isInteger(n)&&n>=0&&n<s.config.count
const eraseTask=(s:LogisticsState,id:number)=>{s.transfers=tasks(s).filter(t=>t.id!==id)}
const near=(a:{x:number;y:number},b:GridCell)=>Math.abs(a.x-b.col)+Math.abs(a.y-b.row)<EPS
const pending=new WeakMap<GameState,{taskId:number;sourceId:string;columnId:string;amount:number}>()
const watched=new WeakMap<GameState,LogisticsState>()

/** Must be registered before battle updates; canonical losses/merges/moves retain task identity. */
export function migrateLegacyLogistics(s:LogisticsState):void {
 for(const [index,sec] of s.sectors.entries()){
  const legacy=sec.logistics as Partial<Record<Side,{kind:'withdraw'|'transfer';target:number;amount:number;exit:GridCell;cohort?:Record<string,number>}>>|undefined
  if(!legacy)continue
  for(const side of ['blue','red'] as const){
   const old=legacy[side];if(!old)continue
   const entities=field(sec.game,side)
   const raw=old.cohort??Object.fromEntries(entities.filter(p=>near(p,old.exit)).map(p=>[p.id,p.troops]))
   const shares=Object.entries(raw).map(([id,n])=>[id,Math.min(n,entities.find(p=>p.id===id)?.troops??0)] as const).filter(([,n])=>n>0)
   const total=shares.reduce((n,[,v])=>n+v,0),amount=Math.min(Math.floor(total+EPS),Math.floor(old.amount))
   if(amount>=1)tasks(s).push({id:++s.sequence,side,sector:index,kind:old.kind,target:old.target,amount,exit:old.exit,cohort:Object.fromEntries(shares.map(([id,n])=>[id,n*amount/total]))})
   delete legacy[side]
  }
 }
}
export function observeLogistics(s:LogisticsState):void {
 migrateLegacyLogistics(s)
 for(const [index,sec]of s.sectors.entries()){
  if(watched.get(sec.game)===s)continue
  watched.set(sec.game,s)
  observeTroops(sec.game,event=>{
   const exact=pending.get(sec.game)
   const affected=tasks(s).filter(t=>t.sector===index&&t.convoyId===undefined)
   const allocation=event.type==='transfer'?taggedTransferAllocations(
    affected.map(t=>({id:t.id,amount:t.cohort[event.fromId]??0})),event.sourceBefore,event.troops,
    exact&&exact.sourceId===event.fromId&&exact.columnId===event.toId?exact.taskId:undefined,
   ):null
   for(const task of affected){
    if(event.type==='transfer'){
     const before=task.cohort[event.fromId]??0
     const moved=allocation?.get(task.id)??0
     if(moved>0){task.cohort[event.fromId]=Math.max(0,before-moved);task.cohort[event.toId]=(task.cohort[event.toId]??0)+moved}
    }else if(task.cohort[event.id])task.cohort[event.id]*=event.before>0?Math.max(0,event.after)/event.before:0
   }
  })
 }
}
export function protectedIds(s:LogisticsState,sector:number,side:Side):Set<string> {
 return new Set(tasks(s).filter(t=>t.side===side&&t.sector===sector&&t.convoyId===undefined).flatMap(t=>Object.entries(t.cohort).filter(([,n])=>n>EPS).map(([id])=>id)))
}
export function reservedAmount(s:LogisticsState,sector:number,side:Side,id:string):number {
 return tasks(s).filter(t=>t.side===side&&t.sector===sector&&t.convoyId===undefined).reduce((n,t)=>n+(t.cohort[id]??0),0)
}
function reconcile(s:LogisticsState,task:TransferTask):void {
 if(task.convoyId!==undefined)return
 const entities=new Map(field(s.sectors[task.sector].game,task.side).map(p=>[p.id,p.troops]))
 for(const id of Object.keys(task.cohort)){
  task.cohort[id]=Math.max(0,Math.min(task.cohort[id],entities.get(id)??0))
  if(task.cohort[id]<EPS)delete task.cohort[id]
 }
 task.amount=Math.floor(Object.values(task.cohort).reduce((a,b)=>a+b,0)+EPS)
}
function completeAssembly(s:LogisticsState,task:TransferTask):void {
 const assembly=task.assembly;if(!assembly)return
 const orders=s.sectors[assembly.sector].orders[task.side]
 if(orders.reserve?.assemblyId===assembly.id)delete orders.reserve
 delete task.assembly
}
export function requestTransfer(s:LogisticsState,side:Side,sector:number,sourceId:string,kind:TransferTask['kind'],target:number,percent:number,amount?:number):string|null {
 observeLogistics(s)
 if(!validSector(s,sector)||!validSector(s,target)||(kind==='transfer'&&sector===target))return 'Выберите другой район'
 if(![25,50,75,100].includes(percent))return 'Выберите 25, 50, 75 или 100%'
 const sec=s.sectors[sector],order=sec.orders[side].reserve
 const source=sec.game.outposts.find(p=>p.id===sourceId&&p.side===side)
 if(!source||!order||Math.hypot(source.x-order.to.col,source.y-order.to.row)>(order.radius??1.4))return 'Выберите собранный резерв'
 if(!source.ready||isGroundPositionInContact(sec.game,source))return 'Резерв закрепляется или ведёт бой'
 const available=Math.max(0,source.troops-reservedAmount(s,sector,side,sourceId)),n=amount??Math.floor(available*percent/100)
 if(!Number.isInteger(n)||n<1||n>Math.floor(available+EPS))return 'Недостаточно свободного резерва'
 order.assemblyId??=++s.sequence
 tasks(s).push({id:++s.sequence,side,sector,kind,target,cohort:{[sourceId]:n},amount:n,assembly:{sector,id:order.assemblyId}})
 observeLogistics(s);note(s,side,sector,`${n} ед. направлено ${kind==='withdraw'?'в тыл бригады':'в РО-'+String(target+1).padStart(2,'0')}`)
 return null
}
export function cancelTransfer(s:LogisticsState,side:Side,id:number):string|null {
 observeLogistics(s)
 const task=tasks(s).find(t=>t.id===id&&t.side===side);if(!task)return 'Маршрут уже завершён'
 if(task.convoyId!==undefined){const c=s.convoys.find(c=>c.id===task.convoyId);if(c)c.paused=true;task.paused=true}
 else task.paused=true // Keep the physical cohort selectable when its local leg finishes.
 note(s,side,task.sector,'Дальнейший маршрут остановлен')
 return null
}
export function rerouteTransfer(s:LogisticsState,side:Side,id:number,kind:TransferTask['kind'],target:number,opt:LogisticsOptions={},selection?:TransferSelection):string|null {
 observeLogistics(s)
 const signature=JSON.stringify(['task',id,kind,target,selection?.amount,selection?.percent]),intent=intentState(s,side,selection,signature)
 if(intent==='duplicate')return null
 if(intent==='invalid')return 'Повторный запрос не совпадает с исходным'
 let task=tasks(s).find(t=>t.id===id&&t.side===side)
 if(!task||!validSector(s,target))return 'Маршрут недоступен'
 const convoyId=task.convoyId
 if(convoyId!==undefined&&s.convoys.find(c=>c.id===convoyId)?.kind!=='neighbor'){
  const error=rerouteConvoy(s,side,convoyId,kind==='withdraw'?'rear':'reinforce',target,opt,selection?{...selection,requestId:undefined}:undefined)
  if(!error)rememberIntent(s,side,selection,signature)
  return error
 }
 reconcile(s,task)
 const amount=selectedAmount(task.amount,selection);if(amount===null)return 'Неверная численность группы'
 if(convoyId!==undefined&&!s.convoys.some(c=>c.id===convoyId))return 'Маршрут недоступен'
 if(amount<task.amount){
  const original=task,total=original.amount
  const split:TransferTask={...structuredClone(original),id:++s.sequence,amount,cohort:{}}
  for(const [entity,count] of Object.entries(original.cohort)){const share=count*amount/total;split.cohort[entity]=share;original.cohort[entity]-=share}
  original.amount-=amount
  if(original.convoyId!==undefined){
   const source=s.convoys.find(c=>c.id===original.convoyId);if(!source)return 'Маршрут недоступен'
   const convoy={...structuredClone(source),id:++s.sequence,amount,taskId:split.id,delivered:0}
   source.amount-=amount;s.convoys.push(convoy);split.convoyId=convoy.id
  }
  tasks(s).push(split);task=split
 }
 if(kind==='transfer'&&target===task.sector&&task.convoyId===undefined){eraseTask(s,task.id);rememberIntent(s,side,selection,signature);return null}
 task.kind=kind;task.target=target;task.exit=undefined;task.entry=undefined;task.waiting=undefined;task.paused=false
 if(task.convoyId!==undefined){const c=s.convoys.find(c=>c.id===task.convoyId);if(c){c.paused=false;c.final=target}}
 rememberIntent(s,side,selection,signature)
 return null
}
function safeCell(g:GameState,side:Side,p:GridCell):boolean {
 if(!getMapCell(g.match.mapId,p.col,p.row).layers.passable)return false
 if([...g.blueBases,...g.redBases].some(b=>near(b,p)))return false
 return ![...g.outposts,...g.columns.filter(c=>!c.arrived)].some(o=>o.side!==side&&o.troops>0&&!concealedSmallGroup(g,o)&&Math.abs(o.x-p.col)+Math.abs(o.y-p.row)<=1)
}
/** Small entry defenders are met by the ordinary tactical combat engine. This
 * only permits entry; it grants neither victory nor immunity to the arriving group. */
export function entryDefense(g:GameState,side:Side,p:GridCell):number {
 return [...g.outposts,...g.columns.filter(c=>!c.arrived)]
  .filter(o=>o.side!==side&&o.troops>0&&Math.abs(o.x-p.col)+Math.abs(o.y-p.row)<=1)
  .reduce((sum,o)=>sum+o.troops,0)
}
function canEnter(s:LogisticsState,index:number,side:Side,p:GridCell):boolean {
 const g=s.sectors[index].game
 return currentRules(s)?getMapCell(g.match.mapId,p.col,p.row).layers.passable
  &&![...g.blueBases,...g.redBases].some(b=>near(b,p))&&entryDefense(g,side,p)<=7:safeCell(g,side,p)
}
function defaultPair(s:LogisticsState,from:number,to:number,side:Side):{exit:GridCell;entry:GridCell}|null {
 for(const row of (side==='blue'?[16,17,15,18,14,19]:[3,2,4,1,5,0])){
  const exit={col:to>from?9:0,row},entry={col:to>from?0:9,row}
  if(safeCell(s.sectors[from].game,side,exit)&&canEnter(s,to,side,entry))return {exit,entry}
 }
 return null
}
function rearGate(s:LogisticsState,sector:number,side:Side):GridCell|null {
 const row=side==='blue'?18:1
 for(const col of [5,4,6,3,7,2,8,1,9,0])if(safeCell(s.sectors[sector].game,side,{col,row}))return {col,row}
 return null
}
function chooseExit(s:LogisticsState,task:TransferTask,opt:LogisticsOptions):boolean {
 const g=s.sectors[task.sector].game
 if(task.exit&&safeCell(g,task.side,task.exit)&&
   (task.kind==='withdraw'||task.entry&&task.sector!==task.target&&canEnter(s,task.sector+Math.sign(task.target-task.sector),task.side,task.entry)))return true
 if(task.kind==='withdraw'){
  const p=opt.rearGate?opt.rearGate(s,task.sector,task.side):rearGate(s,task.sector,task.side)
  if(!p){task.waiting='route';return false}task.exit=p;task.entry=undefined
 }else{
  if(task.sector===task.target){eraseTask(s,task.id);return false}
  const next=task.sector+Math.sign(task.target-task.sector)
  const pair=opt.pairedGate?opt.pairedGate(s,task.sector,next,task.side):defaultPair(s,task.sector,next,task.side)
  if(!pair){task.waiting='entry';return false}task.exit=pair.exit;task.entry=pair.entry
 }
 const sources=field(g,task.side).filter(p=>(task.cohort[p.id]??0)>EPS)
 if(!sources.some(p=>near(p,task.exit!)||findPath(g.match.mapId,{col:Math.round(p.x),row:Math.round(p.y)},task.exit!))){task.waiting='route';return false}
 task.waiting=undefined;return true
}
/** Executes at most one accepted canonical deployment. Caller owns the shared human-paced clock. */
export function logisticsActionForBattalion(s:LogisticsState,index:number,side:Side,opt:LogisticsOptions={},blocked?:ReadonlySet<string>):PlayerAction|null {
 observeLogistics(s)
 for(const task of tasks(s).filter(t=>t.sector===index&&t.side===side&&t.convoyId===undefined&&!t.paused)){
  reconcile(s,task);if(task.amount<1)continue
  if(!chooseExit(s,task,opt))continue
  const g=s.sectors[index].game,target=task.exit!
  const sources=[...bases(g,side),...g.outposts.filter(p=>p.side===side&&p.ready)]
    .filter(p=>(task.cohort[p.id]??0)>EPS&&!near(p,target)).sort((a,b)=>(task.cohort[b.id]??0)-(task.cohort[a.id]??0))
  for(const source of sources){
   // Fractional tagged survivors may share an entity with unselected troops.
   // A whole escort moves with them; only the tagged share is exported later.
   const count=Math.min(Math.ceil(task.cohort[source.id]-EPS),Math.floor(source.troops))
   if(count<1)continue
   const columnId=`${side}:logistics:${++g.nextEntitySeq[side]}`
   pending.set(g,{taskId:task.id,sourceId:source.id,columnId,amount:count})
   const result=deployTroops(g,source.x,source.y,target.col,target.row,side,100,columnId,count,blocked)
   pending.delete(g)
   if(result){completeAssembly(s,task);task.waiting=undefined;return {type:'deploy',payload:{fromX:source.x,fromY:source.y,toX:target.col,toY:target.row,percentage:result.percentage}}}
   task.waiting=isGroundPositionInContact(g,source)?'contact':'route'
  }
 }
 return null
}
export function taskReadyAmount(s:LogisticsState,task:TransferTask):number {
 if(!task.exit||task.convoyId!==undefined)return 0
 const g=s.sectors[task.sector].game
 return Math.floor(g.outposts.filter(p=>p.side===task.side&&p.ready&&near(p,task.exit!)&&!isGroundPositionInContact(g,p)).reduce((n,p)=>n+Math.min(p.troops,task.cohort[p.id]??0),0)+EPS)
}
const fallbackRear=(s:LogisticsState,i:number):Point=>({x:.28,y:(i+.5)/s.config.count})
const fallbackField=(s:LogisticsState,i:number,p:GridCell,side:Side):Point=>({x:.54+(side==='blue'?19.5-p.row:p.row+.5)/20*.46,y:(i+(p.col+.5)/10)/s.config.count})
function roadRoute(s:LogisticsState,c:RoadConvoy,opt:LogisticsOptions,origin?:Point):Point[] {
 const rear=(i:number)=>opt.rearPoint?.(i,c.side)??fallbackRear(s,i)
 const fp=(i:number,p:GridCell)=>opt.fieldPoint?.(i,p,c.side)??fallbackField(s,i,p,c.side)
 const from=origin??(c.kind==='withdraw'?fp(c.from,c.exit??{col:5,row:c.side==='blue'?18:1}):c.kind==='neighbor'?fp(c.from,c.exit??{col:c.to>c.from?9:0,row:c.entry?.row??(c.side==='blue'?16:3)}):rear(c.from))
 const to=c.kind==='reinforce'?(opt.basePoint?.(c.to,c.side)??fp(c.to,{col:5,row:c.side==='blue'?17:2})):c.kind==='neighbor'?fp(c.to,c.entry!):rear(c.to)
 return opt.route?.(from,to,{kind:c.kind,side:c.side,from:c.from,to:c.to})??[from,to]
}
export function prepareConvoy(s:LogisticsState,c:RoadConvoy,opt:LogisticsOptions={}):void{
 if(c.route)return
 const progress=c.duration>0?c.elapsed/c.duration:0
 c.route=roadRoute(s,c,opt,c.position);c.routeScale=opt.routeScale
 if(currentRules(s)&&!c.route.length){
  c.routeBlocked=true;c.waiting='route'
  c.position??=c.kind==='neighbor'||c.kind==='withdraw'
   ?opt.fieldPoint?.(c.from,c.exit??{col:5,row:c.side==='blue'?18:1},c.side)??fallbackField(s,c.from,c.exit??{col:5,row:c.side==='blue'?18:1},c.side)
   :opt.rearPoint?.(c.from,c.side)??fallbackRear(s,c.from)
  return
 }
 c.routeBlocked=false
 if(opt.duration){c.duration=Math.max(.1,opt.duration(c.route,c.kind));c.elapsed=progress*c.duration}
}
export function convoyPoint(c:RoadConvoy):Point {
 const path=c.route??[];if(!path.length)return {...c.position??{x:0,y:0}};if(path.length===1)return {...path[0]}
 const lengths=path.slice(1).map((p,i)=>Math.hypot((p.x-path[i].x)*(c.routeScale?.x??1),(p.y-path[i].y)*(c.routeScale?.y??1))),total=lengths.reduce((a,b)=>a+b,0)
 let remaining=total*Math.max(0,Math.min(1,c.elapsed/Math.max(EPS,c.duration)))
 for(let i=0;i<lengths.length;i++){if(remaining<=lengths[i]+EPS){const t=lengths[i]>EPS?remaining/lengths[i]:1;return {x:path[i].x+(path[i+1].x-path[i].x)*t,y:path[i].y+(path[i+1].y-path[i].y)*t}}remaining-=lengths[i]}
 return {...path.at(-1)!}
}
export function cancelConvoy(s:LogisticsState,side:Side,id:number,opt:LogisticsOptions={}):string|null {
 const c=s.convoys.find(c=>c.id===id&&c.side===side);if(!c)return 'Группа уже прибыла'
 prepareConvoy(s,c,opt);c.paused=true
 const task=tasks(s).find(t=>t.id===c.taskId);if(task)task.paused=true
 return null
}
export function rerouteConvoy(s:LogisticsState,side:Side,id:number,kind:'rear'|'reinforce',target:number,opt:LogisticsOptions={},selection?:TransferSelection):string|null {
 const signature=JSON.stringify(['convoy',id,kind,target,selection?.amount,selection?.percent]),intent=intentState(s,side,selection,signature)
 if(intent==='duplicate')return null
 if(intent==='invalid')return 'Повторный запрос не совпадает с исходным'
 let c=s.convoys.find(c=>c.id===id&&c.side===side);if(!c||!validSector(s,target))return 'Маршрут недоступен'
 const amount=selectedAmount(c.amount,selection);if(amount===null)return 'Неверная численность группы'
 prepareConvoy(s,c,opt);const position=convoyPoint(c)
 const next={...c,kind,to:target},route=roadRoute(s,next,opt,position)
 if(currentRules(s)&&!route.length)return 'Нет связного маршрута к выбранному району'
 if(amount<c.amount){
  const original=c;c={...structuredClone(c),id:++s.sequence,amount,taskId:undefined,delivered:0}
  original.amount-=amount
  const task=tasks(s).find(t=>t.id===original.taskId);if(task)task.amount=original.amount
  s.convoys.push(c)
 }
 if(c.taskId!==undefined)eraseTask(s,c.taskId)
 c.kind=kind;c.to=target;c.taskId=undefined;c.final=undefined;c.entry=undefined;c.paused=false;c.elapsed=0;c.waiting=undefined;c.arrivedAt=undefined;c.routeBlocked=false;c.position=position
 delete c.intake
 c.route=route;c.routeScale=opt.routeScale;c.duration=Math.max(.1,opt.duration?.(c.route,kind)??8+Math.abs(c.to-c.from)*8)
 rememberIntent(s,side,selection,signature)
 return null
}
function arrive(g:GameState,side:Side,p:GridCell,amount:number):string {
 const existing=g.outposts.find(o=>o.side===side&&near(o,p))
 if(existing){existing.troops+=amount;updateFieldIntel(g);return existing.id}
 const level=troopsToTier(amount),duration=CONFIG.buildTime*getConstructionTimeMultiplier(g.match.mapId,p.col,p.row),id=`${side}:brigade:${++g.nextEntitySeq[side]}`
 g.outposts.push({id,side,x:p.col,y:p.row,troops:amount,level,range:level,size:level,ready:false,buildTimer:duration,buildDuration:duration,connected:false,withdrawalLocked:false})
 updateFieldIntel(g)
 return id
}
function takeReady(s:LogisticsState,task:TransferTask):number {
 let remaining=task.amount;const g=s.sectors[task.sector].game
 for(const p of g.outposts.filter(p=>p.side===task.side&&p.ready&&task.exit&&near(p,task.exit)&&!isGroundPositionInContact(g,p))){
  const n=Math.min(remaining,Math.floor(Math.min(p.troops,task.cohort[p.id]??0)+EPS));if(p.assaultMission)p.assaultMission.troops*=Math.max(0,(p.troops-n)/p.troops);p.troops-=n;task.cohort[p.id]-=n;remaining-=n
 }
 g.outposts=g.outposts.filter(p=>p.troops>0);return task.amount-remaining
}
function reachableAlternateGate(s:LogisticsState,c:RoadConvoy,pair:{exit:GridCell;entry:GridCell}):boolean {
 if(Math.abs(c.to-c.from)!==1||!canEnter(s,c.to,c.side,pair.entry))return false
 if(!c.exit)return false
 const g=s.sectors[c.from].game,blocked=new Set(supplyObstructions(g,c.side).keys())
 return !!findPath(g.match.mapId,c.exit,pair.exit,blocked)
}
function recordArrival(s:LogisticsState,c:RoadConvoy,amount:number):void {
 if(!currentRules(s)||amount<=0)return
 s.logisticsArrivals??=[]
 s.logisticsArrivals.push({sequence:++s.sequence,convoyId:c.id,amount,time:s.time,sector:c.to,side:c.side,kind:c.kind})
 s.logisticsArrivals=s.logisticsArrivals.slice(-256)
}

/** Queue state is shared by UI/AAR. Amounts are disjoint: travelling cargo is
 * not also counted as waiting, and delivered troops exist only in base state. */
export function supplyQueueStatus(s:LogisticsState,sector:number,side:Side){
 const convoys=s.convoys.filter(c=>c.side===side&&c.to===sector&&c.kind==='reinforce'&&c.amount>0)
 return { ...baseSupplyStatus(s.sectors[sector].game,side),
  travelling:convoys.filter(c=>c.arrivedAt===undefined).reduce((n,c)=>n+c.amount,0),
  waiting:convoys.filter(c=>c.arrivedAt!==undefined).reduce((n,c)=>n+c.amount,0),
  queue:convoys.filter(c=>c.arrivedAt!==undefined).sort((a,b)=>(a.arrivedAt!-b.arrivedAt!)||a.id-b.id)
   .map(c=>({id:c.id,amount:c.amount,paused:!!c.paused,arrivedAt:c.arrivedAt!,waiting:c.waiting})),
 }
}
/** Commander-sent cargo is a ten-second batch, not natural +1 regeneration.
 * One FIFO head uses the receiving district's available approaches. Remaining
 * cargo stays physical; neither waiting nor a stalled clock banks extra supply. */
export const RESERVE_INTAKE_SECONDS = 10
function unloadReserveBatch(s:LogisticsState,sector:number,side:Side,queue:RoadConvoy[],dt:number):void {
 const g=s.sectors[sector].game
 g.baseSupply??={revision:1,sides:{}}
 const clock=g.baseSupply.sides[side]??={at:g.time-dt,credit:{}}
 const sharedElapsed=Math.max(0,Math.min(.1,dt,g.time-clock.at));clock.at=Math.max(clock.at,g.time)
 const c=queue[0];if(!c)return
 const bs=bases(g,side),status=baseSupplyStatus(g,side)
 const memory=c.intake??={size:c.amount,credit:0,at:g.time}
 const elapsed=Math.max(0,Math.min(sharedElapsed,g.time-memory.at));memory.at=Math.max(memory.at,g.time)
 const factors=new Map(status.bases.map(b=>[b.id,b.factor]))
 const factor=bs.length?bs.reduce((n,b)=>n+(factors.get(b.id)??0),0)/bs.length:0
 for(const item of queue)item.waiting=factor<=0?'entry':'supply'
 if(factor<=0||elapsed<=0)return
 const credit=memory.credit+elapsed*memory.size/RESERVE_INTAKE_SECONDS*factor
 const amount=Math.min(c.amount,Math.floor(credit+1e-9))
 memory.credit=Math.max(0,credit-amount)
 const open=bs.filter(b=>(factors.get(b.id)??0)>0)
 // 50 is the natural-regeneration ceiling, not a storage limit for real cargo.
 // Distribute into reachable base cells, keeping their strengths balanced.
 for(let i=0;i<amount;i++){
  const base=open.reduce((a,b)=>b.troops<a.troops?b:a)
  base.troops++;base.lastRegen=g.time
 }
 if(!amount)return
 recordArrival(s,c,amount);c.amount-=amount;c.delivered=(c.delivered??0)+amount
 if(c.amount<=0){if(c.taskId!==undefined)eraseTask(s,c.taskId);note(s,side,sector,`В базу поступила вся партия резерва: ${c.delivered} ед.`)}
}
function unloadBaseQueues(s:LogisticsState,dt:number):void {
 for(let sector=0;sector<s.sectors.length;sector++)for(const side of ['blue','red'] as const){
  const queue=s.convoys.filter(c=>c.side===side&&c.to===sector&&c.kind==='reinforce'&&c.arrivedAt!==undefined&&!c.paused&&c.amount>0)
   .sort((a,b)=>(a.arrivedAt!-b.arrivedAt!)||a.id-b.id)
  if(s.config.reserveIntakeRules===1){unloadReserveBatch(s,sector,side,queue,dt);continue}
  const g=s.sectors[sector].game,available=queue.reduce((n,c)=>n+c.amount,0)
  let delivered=advanceBaseSupply(g,side,dt,available)
  const status=baseSupplyStatus(g,side),full=bases(g,side).every(b=>b.troops>=CONFIG.baseTroopsMax)
  for(const c of queue){
   const amount=Math.min(c.amount,delivered)
   recordArrival(s,c,amount)
   c.amount-=amount;c.delivered=(c.delivered??0)+amount;delivered-=amount
   c.waiting=status.status==='blocked'?'entry':full?'capacity':'supply'
   if(amount)note(s,side,sector,`В базу поступило ${amount} ед.; в этой группе ожидает ${c.amount}`)
   if(c.amount<=0&&c.taskId!==undefined)eraseTask(s,c.taskId)
  }
 }
}
/** Progress physical travel, readiness and automatic borders; never issues infantry commands. */
export function tickLogistics(s:LogisticsState,dt:number,opt:LogisticsOptions={}):void {
 observeLogistics(s)
 const elapsed=currentRules(s)?Math.min(.1,Math.max(0,Number.isFinite(dt)?dt:0)):Math.max(0,dt)
 // Travel first: a newly launched convoy cannot advance twice in the same simulation tick.
 for(const c of [...s.convoys]){
  if(currentRules(s)&&c.kind==='neighbor'&&Math.abs(c.to-c.from)!==1){c.waiting='route';continue}
  if(currentRules(s)&&c.routeBlocked)c.route=undefined
  prepareConvoy(s,c,opt);if(c.paused||currentRules(s)&&c.routeBlocked)continue
  c.elapsed=Math.min(c.duration,c.elapsed+elapsed);if(c.elapsed+EPS<c.duration)continue
  const task=tasks(s).find(t=>t.id===c.taskId)
  if(c.kind==='rear'||c.kind==='withdraw')s.reserve[c.side][c.to]+=c.amount
  else if(c.kind==='reinforce'){
   if(currentRules(s)){c.arrivedAt??=s.time;if(s.config.reserveIntakeRules===1)c.intake??={size:c.amount,credit:0,at:s.sectors[c.to].game.time};c.waiting='supply';continue}
   const bs=bases(s.sectors[c.to].game,c.side),whole=Math.floor(c.amount/bs.length),remainder=c.amount%bs.length
   bs.forEach((b,i)=>b.troops+=whole+(i<remainder?1:0));note(s,c.side,c.to,`Комбриг ввёл в базу ${c.amount} ед. резерва`)
  }else{
   const g=s.sectors[c.to].game
   if(!c.entry||!canEnter(s,c.to,c.side,c.entry)){
    const pair=opt.pairedGate?opt.pairedGate(s,c.from,c.to,c.side):defaultPair(s,c.from,c.to,c.side)
    if(pair&&(!c.entry||pair.entry.col!==c.entry.col||pair.entry.row!==c.entry.row)&&(!currentRules(s)||reachableAlternateGate(s,c,pair))){
     const position=convoyPoint(c),next={...c,entry:pair.entry,exit:pair.exit},route=roadRoute(s,next,opt,position)
     if(route.length||!currentRules(s)){c.entry=pair.entry;c.exit=pair.exit;c.route=route;c.position=position;c.elapsed=0;c.duration=Math.max(.1,opt.duration?.(c.route,c.kind)??4)}
    }
    c.waiting='entry'
    if(task)task.waiting='entry';continue
   }
   const id=arrive(g,c.side,c.entry,c.amount)
   if(task){task.sector=c.to;task.cohort={[id]:c.amount};task.amount=c.amount;task.convoyId=undefined;task.exit=undefined;task.entry=undefined;task.waiting='arrival';if(task.kind==='transfer'&&task.target===c.to)eraseTask(s,task.id)}
   else if(c.final!==undefined&&c.final!==c.to)tasks(s).push({id:++s.sequence,side:c.side,sector:c.to,target:c.final,kind:'transfer',cohort:{[id]:c.amount},amount:c.amount,waiting:'arrival'})
   note(s,c.side,c.to,`Из РО-${String(c.from+1).padStart(2,'0')} прибыло ${c.amount} ед.`)
  }
  if(c.kind!=='neighbor'&&task)eraseTask(s,task.id)
  recordArrival(s,c,c.amount)
  c.amount=0
 }
 if(currentRules(s))unloadBaseQueues(s,elapsed)
 s.convoys=s.convoys.filter(c=>c.amount>0)
 for(const task of [...tasks(s)]){
  if(task.convoyId!==undefined)continue
  reconcile(s,task)
  if(task.amount<1){eraseTask(s,task.id);note(s,task.side,task.sector,'Группа резерва потеряна');continue}
  if(task.paused)continue
  if(!chooseExit(s,task,opt)||taskReadyAmount(s,task)<task.amount)continue
  const amount=takeReady(s,task);if(amount<1)continue
  const to=task.kind==='withdraw'?task.target:task.sector+Math.sign(task.target-task.sector),kind=task.kind==='withdraw'?'withdraw':'neighbor'
  const c:RoadConvoy={id:++s.sequence,side:task.side,from:task.sector,to,amount,elapsed:0,duration:kind==='neighbor'?4:8+Math.abs(to-task.sector)*8,kind,entry:task.entry,exit:task.exit,final:task.target,taskId:task.id}
  prepareConvoy(s,c,opt)
  completeAssembly(s,task)
  s.convoys.push(c);task.convoyId=c.id;task.cohort={};task.amount=amount;task.waiting=undefined
 }
}
