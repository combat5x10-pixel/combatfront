import type { GameState } from '@core/mechanics/mechanic1/game-types'
import type { PlayerAction } from '@core/types'
import type { TroopEvent } from '@core/mechanics/mechanic1/troop-events'
import { canSideObserveCell, isGroundPositionInContact } from '@core/mechanics/mechanic1/update'
import { forceKey, knownForce } from '@core/mechanics/mechanic1/terrain-experiment'
import type { ScenarioRuntime, Point } from './scenarios'
import type { Stage } from './operations'
import { COMPANY_OPERATIONS, isCompanyMission } from './company'

export interface CompanyState {
 revision:1;merges:number;splits:number;withdrawals:number;maxMass:number;observedShots:number
 smallAreas:string[];searchTime:number;patrolFound:boolean;rearGuards:Record<string,number>
 guardCommitted:number;guardLost:number;guardReturned:number;initialTroops:number
 westCovered?:boolean
}
export const createCompanyState=(s:GameState):CompanyState=>({revision:1,merges:0,splits:0,withdrawals:0,maxMass:0,observedShots:0,smallAreas:[],searchTime:0,patrolFound:false,rearGuards:{},guardCommitted:0,guardLost:0,guardReturned:0,initialTroops:[...s.blueBases,...s.outposts].filter(o=>o.side==='blue').reduce((n,o)=>n+o.troops,0)})
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
const liveBlue=(s:GameState)=>s.outposts.filter(o=>o.side==='blue'&&o.ready&&o.troops>=1)
function note(s:GameState,r:ScenarioRuntime,text:string,p?:Point){r.events.push({time:s.gameTime,text,...(p?{x:p.x,y:p.y}:{})});if(r.events.length>80)r.events.shift()}
export function validCompanyState(v:unknown):v is CompanyState {
 const c=v as CompanyState|null
 return !!c&&c.revision===1&&['merges','splits','withdrawals','maxMass','observedShots','searchTime','guardCommitted','guardLost','guardReturned','initialTroops'].every(k=>Number.isFinite((c as unknown as Record<string,number>)[k])&&(c as unknown as Record<string,number>)[k]>=0)
 && Array.isArray(c.smallAreas)&&c.smallAreas.length<=10&&c.smallAreas.every(k=>typeof k==='string'&&k in COMPANY_OPERATIONS.c01.areas)
 &&typeof c.patrolFound==='boolean'&&!!c.rearGuards&&typeof c.rearGuards==='object'&&!Array.isArray(c.rearGuards)&&Object.keys(c.rearGuards).length<=1024&&Object.values(c.rearGuards).every(n=>Number.isFinite(n)&&n>=0&&n<=1000)
 &&c.guardLost+c.guardReturned<=c.guardCommitted+.01&&(c.westCovered===undefined||typeof c.westCovered==='boolean')
}
// Shares the existing campaign listener, so native split/merge/loss accounting stays intact.
export function companyTroopEvent(s:GameState,r:ScenarioRuntime,e:TroopEvent):void {
 const c=r.company;if(!c)return
 if(e.type==='transfer'){
  const from=[...s.blueBases,...s.outposts,...s.columns].find(o=>o.id===e.fromId)
  const to=s.outposts.find(o=>o.id===e.toId&&o.side==='blue'&&o.troops>=1)
  if(from?.side==='blue'&&to&&from.id!==to.id){c.merges++;if(c.merges<=3)note(s,r,'Отряды соединились. Численность, радиус действия и скорость захвата изменились.',to)}
  // Move the existing cohort first. Repeated contact must not count veterans twice.
  const n=c.rearGuards[e.fromId]??0
  if(n>0&&e.sourceBefore>0){const moved=n*Math.min(1,e.troops/e.sourceBefore);c.rearGuards[e.fromId]=Math.max(0,n-moved);c.rearGuards[e.toId]=(c.rearGuards[e.toId]??0)+moved;if(c.rearGuards[e.fromId]<1e-8)delete c.rearGuards[e.fromId]}
  if(from?.side==='blue'&&!('path'in from)&&e.troops<e.sourceBefore){
   c.splits++
   if(isGroundPositionInContact(s,from)){
    c.withdrawals++;const retained=e.sourceBefore-e.troops
    const existing=c.rearGuards[e.fromId]??0
    c.guardCommitted+=Math.max(0,retained-existing);c.rearGuards[e.fromId]=retained
    note(s,r,`Частичный выход: ${Math.floor(e.troops)} бойцов высвобождаются, ${Math.ceil(retained)} остаются прикрывать.`,from)
   }
  }
 }else if(c.rearGuards[e.id]){
  const before=c.rearGuards[e.id],after=before*(e.before>0?e.after/e.before:0)
  c.guardLost+=before-after;c.rearGuards[e.id]=after;if(after<1e-8)delete c.rearGuards[e.id]
 }
}
export function companyCommand(s:GameState,r:ScenarioRuntime,a:PlayerAction):void {
 const c=r.company;if(!c||a.type!=='artillery')return
 const p=a.payload as {toX:number;toY:number}
 if([...s.outposts,...s.columns].some(o=>o.side==='red'&&o.troops>0&&Math.round(o.x)===p.toX&&Math.round(o.y)===p.toY&&knownForce(s,'blue',o))){c.observedShots++;note(s,r,'Огонь по подтверждённой наблюдением цели.',{x:p.toX,y:p.toY})}
}
export function updateCompany(s:GameState,r:ScenarioRuntime,dt:number):void {
 const c=r.company;if(!c||!isCompanyMission(r.mission))return
 const op=COMPANY_OPERATIONS[r.mission],own=liveBlue(s)
 c.maxMass=Math.max(c.maxMass,...own.map(o=>o.troops))
 for(const [key,p] of Object.entries(op.areas))if(!c.smallAreas.includes(key)&&own.some(o=>o.troops<=7&&dist(o,p)<=1.45)&&canSideObserveCell(s,'blue',p.x,p.y)){
  c.smallAreas.push(key);note(s,r,`Малая группа провела разведку: ${p.name}.`,p)
 }
 const reception=[op.areas.rear,op.areas.reception]
 if(r.mission==='c10'&&r.stage===3&&!c.westCovered
  &&own.filter(o=>dist(o,op.areas.left)<=1.45).reduce((n,o)=>n+o.troops,0)>=8
  &&![...s.outposts,...s.columns].some(o=>o.side==='red'&&o.troops>=3&&dist(o,op.areas.left)<=1.15)){
  c.westCovered=true;note(s,r,'Дополнительная задача: западные дворы прикрыты. Соседи получили защищённый подход.',op.areas.left)
 }
 for(const o of own)if(c.rearGuards[o.id]&&reception.some(p=>dist(o,p)<=1.45)&&!isGroundPositionInContact(s,o)){
  const n=c.rearGuards[o.id];c.guardReturned+=n;delete c.rearGuards[o.id]
  note(s,r,`Прикрытие вернулось: ${Math.floor(n)} бойцов.`,o)
 }
 if(r.mission==='c01'&&r.stage>=2&&!c.patrolFound){
  const patrol=s.outposts.find(o=>o.id==='red:company-patrol'&&o.troops>0)
  if(!patrol){c.patrolFound=true;note(s,r,'Дозор на обратном пути уже нейтрализован.');return}
  const watching=own.some(o=>o.troops<=7&&dist(o,patrol)<=1.6)&&canSideObserveCell(s,'blue',patrol.x,patrol.y)
  c.searchTime=watching?Math.min(5,c.searchTime+dt):0
  if(c.searchTime>=5||knownForce(s,'blue',patrol)){
   c.patrolFound=true
   // Authored search event only: nearby on-map observation, never global reveal.
   if(s.fieldIntel){const revealed=s.fieldIntel.revealed??(s.fieldIntel.revealed=[]);if(!revealed.some(v=>v.key===forceKey(patrol)))revealed.push({key:forceKey(patrol),x:Math.round(patrol.x),y:Math.round(patrol.y)})}
   note(s,r,c.searchTime>=5?'Пять секунд наблюдения за ложбиной: обнаружен замаскированный дозор из двух бойцов.':'Близкий контакт: обнаружен дозор из двух бойцов в ложбине.',patrol)
  }
 }
}
export function companyStatus(s:GameState,r:ScenarioRuntime){
 const op=COMPANY_OPERATIONS[isCompanyMission(r.mission)?r.mission:'c01'],own=liveBlue(s)
 const returned=own.filter(o=>[op.areas.rear,op.areas.reception].some(p=>dist(o,p)<=1.45)&&!isGroundPositionInContact(s,o)).reduce((n,o)=>n+o.troops,0)
 return {mass:Math.max(0,...own.map(o=>o.troops)),returned,patrolAlive:s.outposts.some(o=>o.id==='red:company-patrol'&&o.troops>0)}
}
export function companyStageMet(s:GameState,r:ScenarioRuntime,g:Stage):boolean{
 const c=r.company;if(!c)return true
 const st=companyStatus(s,r)
 return (!g.mass||st.mass>=g.mass)&&(!g.merges||c.merges>=g.merges)&&(!g.disengage||companyReleased(s,r,g))
 &&(!g.capture||s.redArt.hp<=0&&s.redArt.neutralizedBy==='capture')&&(!g.observedShot||c.observedShots>0)
 &&(!g.searchPatrol||c.patrolFound)&&(!g.clearPatrol||!st.patrolAlive)&&(!g.returnTroops||st.returned>=g.returnTroops)
 &&(g.smallRecon??[]).every(k=>c.smallAreas.includes(k))
}
// A successful defeat of the assault also releases the force; waiting for a scripted
// split after the last enemy has gone would make a legitimate victory unwinnable.
export function companyReleased(s:GameState,r:ScenarioRuntime,g:Stage):boolean {
 if((r.company?.withdrawals??0)>0)return true
 return g.waves.length>0&&r.stageWaves===g.waves.length&&r.stageStartedTroops>0
  &&Object.values(r.waveLedger).reduce((n,v)=>n+v,0)<1
  &&!liveBlue(s).some(o=>isGroundPositionInContact(s,o))
}
export function companyChecks(s:GameState,r:ScenarioRuntime,g:Stage):Array<[boolean,string]>{
 const c=r.company;if(!c)return []
 const st=companyStatus(s,r),items:Array<[boolean,string]>=[]
 if(g.smallRecon)items.push([g.smallRecon.every(k=>c.smallAreas.includes(k)),`Малая разведка: ${g.smallRecon.filter(k=>c.smallAreas.includes(k)).length}/${g.smallRecon.length} районов (до 7 бойцов)`])
 if(g.mass)items.push([st.mass>=g.mass,`Готовое соединение: ${Math.floor(st.mass)}/${g.mass}`])
 if(g.merges)items.push([c.merges>=g.merges,`Объединения: ${c.merges}/${g.merges}`])
 if(g.disengage)items.push([companyReleased(s,r,g),'Высвободить силы: частичный выход с прикрытием или разгром сковывающей группы'])
 if(g.capture)items.push([s.redArt.hp<=0&&s.redArt.neutralizedBy==='capture','Батарея захвачена пехотой'])
 if(g.observedShot)items.push([c.observedShots>0,'Огонь по наблюдаемой цели'])
 if(g.searchPatrol)items.push([c.patrolFound,`Поиск дозора: ${Math.floor(c.searchTime)}/5 с наблюдения рядом с ложбиной`])
 if(g.clearPatrol)items.push([!st.patrolAlive,'Дозор на обратном пути нейтрализован'])
 if(g.returnTroops)items.push([st.returned>=g.returnTroops,`В районе приёма: ${Math.floor(st.returned)}/${g.returnTroops}`])
 return items
}
