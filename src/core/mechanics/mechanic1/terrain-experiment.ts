import type { GridCell, Side, MatchConfig } from '../../types'
import type { MapId } from '../../maps/types'
import { getMapCell, getFieldTraversalInfo, getObservationRangeBonus, hasLineOfSight, TERRAIN_RULES_REVISION } from '../../maps/terrain'
import { CONFIG } from './config'
import type { GameState, Base, Outpost, Column, Artillery } from './game-types'
import {troopsToTier} from './unit-tier'
import {getMapDefinition} from '../../maps/catalog'
import type {MapDefinition} from '../../maps/types'
import {FIELD_WORKS_CONFIG,cellDetection,commandLinked,detectionRange,engagementRevealed,fieldRevision2,fieldWorksActive,inJammedZone,jammers,linksActive} from './fortification'

/** Opt-in, versioned rules: old recordings, online and other maps keep their rules. */
export type Posture = 'normal' | 'stealth' | 'observe'
export const FIELD_SPEED = CONFIG.troopSpeed
export const GUN_FIELD_SPEED = CONFIG.artSpeed
export const CONTACT_LIFETIME = 16
export type FieldForce = Base | Outpost | Column | Artillery
export interface Contact {
  side: Side; key: string; observerId: string; x: number; y: number
  kind: 'troops' | 'artillery'; estimate: number; confidence: 'suspected' | 'confirmed'
  observedAt: number; deliveredAt: number
}
export interface DetectionTrack {
  side: Side; key: string; observerId: string; progress: number; lastAt: number
}
export interface FieldIntel {
  revision: 1; lastScan: number; contacts: Contact[]; pending: Contact[]; tracks: DetectionTrack[]
  signatures: Array<{key: string; until: number; reason?: 'attacked'}>
  revealed?: Array<{key:string;x:number;y:number}>
  selectedId: string | null; orderPosture: Posture
}
export const isPosture = (v: unknown): v is Posture => v === 'normal' || v === 'stealth' || v === 'observe'
export const experimental = (s: Pick<GameState,'match'>): boolean => s.match.terrainRules === 1 || s.match.terrainRules === 2
export const experimentalConfig = (m: MatchConfig): MatchConfig => ({...m, terrainRules: TERRAIN_RULES_REVISION})
export const emptyIntel = (): FieldIntel => ({revision:1,lastScan:0,contacts:[],pending:[],tracks:[],signatures:[],selectedId:null,orderPosture:'normal'})
export const forceKey = (f: {id: string}): string => f.id.replace(/:outpost$/, '')
/** Existing tier ranges are unchanged; only small field groups gain camouflage. */
export function groupProfile(troops:number){
  const n=Math.max(1,Number.isFinite(troops)?troops:1)
  return {concealment:n<=7?1:0,fireRange:troopsToTier(n),
    label:n<=7?'Малая группа':'Группа'}
}
const fieldGroup=(f:FieldForce)=>'pathIndex'in f||'buildTimer'in f
export const forceAlive = (f: FieldForce): boolean => 'hp' in f ? f.hp > 0 : f.troops > 0 && !('arrived' in f && f.arrived)
const collectForces=(s:GameState):FieldForce[]=>[...s.blueBases,...s.redBases,...s.outposts,...s.columns,s.blueArt,s.redArt].filter(forceAlive)
type ObservationRead={forces:FieldForce[];mass:Map<string,number>;concealed:Map<FieldForce,boolean>;visible:Record<Side,Map<string,boolean>>}
const observationReads=new WeakMap<GameState,ObservationRead>()
/** A synchronous, read-only render/report pass. Never wrap simulation or orders:
 * troops, signatures and visibility can change within the same simulation tick. */
export function withFieldObservation<T>(s:GameState,read:()=>T):T{
  if(!experimental(s)||observationReads.has(s))return read()
  const forces=collectForces(s),mass=new Map<string,number>()
  for(const f of forces){const k=`${f.side}:${Math.round(f.x)},${Math.round(f.y)}`;mass.set(k,(mass.get(k)??0)+('troops'in f?f.troops:20))}
  observationReads.set(s,{forces,mass,concealed:new Map(),visible:{blue:new Map(),red:new Map()}})
  try{return read()}finally{observationReads.delete(s)}
}
export const fieldForces = (s: GameState): FieldForce[] => observationReads.get(s)?.forces??collectForces(s)
const cell = (f: {x:number;y:number}): GridCell => ({col:Math.round(f.x),row:Math.round(f.y)})
const distance = (a:{x:number;y:number},b:{x:number;y:number}) => Math.hypot(a.x-b.x,a.y-b.y)

/** Preserve the game's normal pace. Only specifically difficult ground adds a cap. */
export function fieldTraversal(mapId: MapId, a: GridCell, b: GridCell, troops = 20, gun = false) {
  return getFieldTraversalInfo(mapId, a, b, troops, gun)
}

export function fieldPath(mapId: MapId, from: GridCell, to: GridCell, troops=20, blocked:ReadonlySet<string>=new Set()):GridCell[]|null{
  const valid=(p:GridCell)=>p.col>=0&&p.col<10&&p.row>=0&&p.row<20
  if(!valid(from)||!valid(to)||blocked.has(`${to.col},${to.row}`)||!getMapCell(mapId,to.col,to.row).layers.passable)return null
  const key=(p:GridCell)=>p.row*10+p.col,start=key(from),goal=key(to)
  const dist=new Map([[start,0]]),prev=new Map<number,number>(),open=new Set([start])
  while(open.size){
    // The frontier is small; selecting its minimum avoids allocating and
    // sorting a fresh array for every visited cell. Preserve the old id tie-break.
    let cur=-1,best=Infinity
    for(const id of open){const d=dist.get(id)!;if(d<best||(d===best&&(cur<0||id<cur))){cur=id;best=d}}
    open.delete(cur)
    if(cur===goal){const path:GridCell[]=[];let id=goal;while(true){path.unshift({col:id%10,row:Math.floor(id/10)});if(id===start)return path;id=prev.get(id)!}}
    const a={col:cur%10,row:Math.floor(cur/10)}
    for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]){
      const b={col:a.col+dx,row:a.row+dy};if(!valid(b)||blocked.has(`${b.col},${b.row}`))continue
      const t=fieldTraversal(mapId,a,b,troops);if(!t.passable)continue
      const next=dist.get(cur)!+1/t.speedMultiplier,id=key(b)
      if(next<(dist.get(id)??Infinity)){dist.set(id,next);prev.set(id,cur);open.add(id)}
    }
  }
  return null
}
export function pathSeconds(mapId:MapId,path:GridCell[],troops=20):number{
  return path.slice(1).reduce((n,b,i)=>n+1/(FIELD_SPEED*fieldTraversal(mapId,path[i],b,troops).speedMultiplier)+.05,0)
}

/** Same observation geometry as the original game, including immediate adjacent cells. */
type ObserverFootprint={map:MapDefinition;rules:MatchConfig['terrainRules'];x:number;y:number;range:number;ready:boolean;group:boolean;cells:Int8Array}
const observerFootprints=new WeakMap<FieldForce,ObserverFootprint>()
export function observerSeesCell(s:GameState,o:FieldForce,x:number,y:number):boolean{
  if(!forceAlive(o))return false
  const col=Math.round(x),row=Math.round(y),group=fieldGroup(o)
  if(group&&Math.max(Math.abs(Math.round(o.x)-col),Math.abs(Math.round(o.y)-row))<=1)return true
  const ready=!('ready'in o)||o.ready
  if(!ready)return false
  const baseRange='lastRegen'in o?3:'range'in o?o.range+1:2,map=getMapDefinition(s.match.mapId)
  let cached=observerFootprints.get(o)
  // Only geometry is cached: life, movement (including fractions), readiness,
  // range and map replacement are checked on every query. No enemy intel or
  // camouflage survives a mutation, and WeakMap entries do not retain units.
  if(!cached||cached.map!==map||cached.rules!==s.match.terrainRules||cached.x!==o.x||cached.y!==o.y||cached.range!==baseRange||cached.ready!==ready||cached.group!==group){
    cached={map,rules:s.match.terrainRules,x:o.x,y:o.y,range:baseRange,ready,group,cells:new Int8Array(200)}
    observerFootprints.set(o,cached)
  }
  const index=row*10+col,inside=col>=0&&col<10&&row>=0&&row<20
  if(inside&&cached.cells[index])return cached.cells[index]===1
  const range=baseRange+getObservationRangeBonus(s.match.mapId,o.x,o.y,col,row)
  const visible=Math.hypot(o.x-col,o.y-row)<=range&&hasLineOfSight(s.match.mapId,cell(o),{col,row},s.match.terrainRules)
  if(inside)cached.cells[index]=visible?1:-1
  return visible
}
/** Camouflage never changes what the group itself sees. It only hides that group. */
export function concealedSmallGroup(s:GameState,f:FieldForce):boolean{
  const context=observationReads.get(s)
  if(!context)return calculateConcealment(s,f)
  const previous=context.concealed.get(f)
  if(previous!==undefined)return previous
  const value=calculateConcealment(s,f);context.concealed.set(f,value);return value
}
function calculateConcealment(s:GameState,f:FieldForce):boolean{
  if(!experimental(s)||!fieldGroup(f)||!('troops'in f)||f.troops>7||!forceAlive(f))return false
  const terrain=getMapCell(s.match.mapId,f.x,f.y)
  if(terrain.layers.concealment==='none'&&terrain.visual?.relief!=='gully')return false
  const at=cell(f),key=forceKey(f)
  // Colocated fragments retain the signature of their combined strength.
  const context=observationReads.get(s)
  if(context){if((context.mass.get(`${f.side}:${at.col},${at.row}`)??0)>7)return false}
  else{
  let mass=0
  for(const group of [f.side==='blue'?s.blueBases:s.redBases,s.outposts,s.columns])for(const o of group){
    if(o.side!==f.side||Math.round(o.x)!==at.col||Math.round(o.y)!==at.row||!forceAlive(o))continue
    mass+='troops'in o?o.troops:20
    if(mass>7)return false
  }
  const gun=f.side==='blue'?s.blueArt:s.redArt
  if(gun.hp>0&&Math.round(gun.x)===at.col&&Math.round(gun.y)===at.row)return false
  }
  if(s.fieldIntel?.revealed?.some(r=>r.key===key&&r.x===at.col&&r.y===at.row))return false
  return !s.fieldIntel?.signatures.some(r=>r.key===key&&!r.reason&&r.until>s.time)
}
export function fieldCanObserveCell(s:GameState,side:Side,x:number,y:number):boolean{
  const context=observationReads.get(s)
  if(!context)return calculateFieldObservation(s,side,x,y)
  const key=`${Math.round(x)},${Math.round(y)}`,previous=context.visible[side].get(key)
  if(previous!==undefined)return previous
  const value=calculateFieldObservation(s,side,x,y);context.visible[side].set(key,value);return value
}
function calculateFieldObservation(s:GameState,side:Side,x:number,y:number):boolean{
  if(fieldWorksActive(s))return calculateFieldWorksObservation(s,side,x,y)
  for(const group of [side==='blue'?s.blueBases:s.redBases,s.outposts,s.columns])for(const o of group){
    if(o.side===side&&observerSeesCell(s,o,x,y))return true
  }
  if(observerSeesCell(s,side==='blue'?s.blueArt:s.redArt,x,y))return true
  // Preserve the old visibility of positions firing beyond the observer's range.
  return s.outposts.some(enemy=>enemy.side!==side&&enemy.ready&&enemy.troops>0
    &&enemy.x===Math.round(x)&&enemy.y===Math.round(y)&&!concealedSmallGroup(s,enemy)
    &&(s.outposts.some(own=>own.ready&&own.side===side&&own.troops>0&&distance(enemy,own)<=enemy.range&&hasLineOfSight(s.match.mapId,cell(enemy),cell(own),s.match.terrainRules))
      ||s.columns.some(own=>!own.arrived&&own.side===side&&own.troops>0&&distance(enemy,own)<=enemy.range&&hasLineOfSight(s.match.mapId,cell(enemy),cell(own),s.match.terrainRules))))
}
/** Field rules: dug-in enemy posts are seen only from closer, observers inside
 * an enemy EW zone lose range, and with links the commander's map receives
 * only what linked observers report. The unit itself still sees and fights.
 * Revision 2: never closer than the concealed post's own fire range, and an
 * enemy engaging a unit of `side` is reported whatever the link. */
function calculateFieldWorksObservation(s:GameState,side:Side,x:number,y:number):boolean{
  const col=Math.round(x),row=Math.round(y),links=linksActive(s)
  if(engagementRevealed(s,side,col,row))return true
  const {concealment:conceal,floor}=cellDetection(s,side,col,row),zones=jammers(s,side==='blue'?'red':'blue')
  const sees=(o:FieldForce):boolean=>{
    if(o.side!==side||(links&&!commandLinked(o))||!observerSeesCell(s,o,x,y))return false
    const penalty=conceal+(zones.length&&inJammedZone(zones,o.x,o.y)?FIELD_WORKS_CONFIG.jamObservationPenalty:0)
    if(penalty<=0)return true
    if(fieldGroup(o)&&Math.max(Math.abs(Math.round(o.x)-col),Math.abs(Math.round(o.y)-row))<=1)return true
    const baseRange='lastRegen'in o?3:'range'in o?o.range+1:2
    return Math.hypot(o.x-col,o.y-row)<=detectionRange(baseRange+getObservationRangeBonus(s.match.mapId,o.x,o.y,col,row),penalty,floor)
  }
  for(const group of [side==='blue'?s.blueBases:s.redBases,s.outposts,s.columns])for(const o of group)if(sees(o))return true
  if(sees(side==='blue'?s.blueArt:s.redArt))return true
  const reporting=(own:Outpost|Column)=>!links||own.connected
  return s.outposts.some(enemy=>enemy.side!==side&&enemy.ready&&enemy.troops>0
    &&enemy.x===col&&enemy.y===row&&!concealedSmallGroup(s,enemy)
    &&(s.outposts.some(own=>own.ready&&own.side===side&&own.troops>0&&reporting(own)&&distance(enemy,own)<=enemy.range&&hasLineOfSight(s.match.mapId,cell(enemy),cell(own),s.match.terrainRules))
      ||s.columns.some(own=>!own.arrived&&own.side===side&&own.troops>0&&reporting(own)&&distance(enemy,own)<=enemy.range&&hasLineOfSight(s.match.mapId,cell(enemy),cell(own),s.match.terrainRules))))
}
export function localDetection(s:GameState,observer:FieldForce,target:FieldForce):boolean{
  return forceAlive(observer)&&forceAlive(target)&&!concealedSmallGroup(s,target)&&observerSeesCell(s,observer,target.x,target.y)
}
export function canEngage(s:GameState,observer:FieldForce,target:FieldForce):boolean{
  if(!experimental(s))return true
  // Camouflage hides a group; it must not silence a defensive line. A hidden
  // group opens fire on a visible enemy in any of the eight adjoining cells.
  // Firing reveals it through markFiring; undiscovered enemies remain hidden.
  if (concealedSmallGroup(s,target)) return false
  return Math.max(Math.abs(observer.x-target.x),Math.abs(observer.y-target.y))<=1.05
    || !concealedSmallGroup(s,observer)
}
export function engagementRadius(s:GameState,a:FieldForce,b:FieldForce,legacy=1.05):number{
  return experimental(s)&&(concealedSmallGroup(s,a)||concealedSmallGroup(s,b))?.49:legacy
}
export function markFiring(s:GameState,f:FieldForce):void{
  if(!experimental(s)||!s.fieldIntel)return
  const key=forceKey(f),old=s.fieldIntel.signatures.find(v=>v.key===key&&!v.reason)
  if(old)old.until=s.time+3;else s.fieldIntel.signatures.push({key,until:s.time+3})
}
export function markAttacked(s:GameState,shooter:FieldForce,target:FieldForce):void{
  if(!experimental(s)||!s.fieldIntel)return
  const key=forceKey(target),old=s.fieldIntel.signatures.find(v=>v.key===key&&v.reason==='attacked')
  if(old)old.until=s.time+3;else s.fieldIntel.signatures.push({key,until:s.time+3,reason:'attacked'})
  const seen=s.fieldIntel.tracks.find(t=>t.observerId===target.id&&t.key===forceKey(shooter))
  if(seen){seen.progress=2;seen.lastAt=s.time}
  else s.fieldIntel.tracks.push({side:target.side,key:forceKey(shooter),observerId:target.id,progress:2,lastAt:s.time})
}
/** A swept physical encounter must survive snapping moving units onto cells. */
export function markEncounter(s:GameState,a:FieldForce,b:FieldForce):void{
  if(!experimental(s)||!s.fieldIntel)return
  for(const [observer,target] of [[a,b],[b,a]]){
    const at=cell(target),revealed=s.fieldIntel.revealed??(s.fieldIntel.revealed=[])
    const seen=revealed.find(r=>r.key===forceKey(target))
    if(seen){seen.x=at.col;seen.y=at.row}else revealed.push({key:forceKey(target),x:at.col,y:at.row})
    const key=forceKey(target),track=s.fieldIntel.tracks.find(t=>t.side===observer.side&&t.observerId===observer.id&&t.key===key)
    if(track){track.progress=2;track.lastAt=s.time}
    else s.fieldIntel.tracks.push({side:observer.side,key,observerId:observer.id,progress:2,lastAt:s.time})
    markFiring(s,observer)
  }
}
export function transferObserver(s:GameState,from:FieldForce,to:FieldForce):void{
  if(!experimental(s)||!s.fieldIntel)return
  const revealed=s.fieldIntel.revealed?.find(r=>r.key===forceKey(from))
  if(revealed){revealed.key=forceKey(to);revealed.x=Math.round(to.x);revealed.y=Math.round(to.y)}
  for(const track of s.fieldIntel.tracks)if(track.observerId===from.id)track.observerId=to.id
  if(s.fieldIntel.selectedId===from.id)s.fieldIntel.selectedId=to.id
}
/** Immediate visible observations; memory contains frozen coordinates only. */
export function updateFieldIntel(s:GameState):void{
  if(!experimental(s))return
  const intel=s.fieldIntel??(s.fieldIntel=emptyIntel()),forces=fieldForces(s)
  for(let i=0;i<forces.length;i++)for(let j=i+1;j<forces.length;j++){
    const a=forces[i],b=forces[j]
    if(a.side!==b.side&&Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))<=.49
      &&(concealedSmallGroup(s,a)||concealedSmallGroup(s,b)))markEncounter(s,a,b)
  }
  intel.lastScan=s.time
  intel.pending=[];intel.tracks=[]
  intel.signatures=intel.signatures.filter(p=>p.until>s.time)
  if(intel.revealed)intel.revealed=intel.revealed.filter(r=>forces.some(f=>forceKey(f)===r.key&&Math.round(f.x)===r.x&&Math.round(f.y)===r.y))
  for(const side of ['blue','red'] as const)for(const report of currentContacts(s,side)){
    const old=intel.contacts.find(c=>c.side===side&&c.key===report.key)
    if(old)Object.assign(old,report);else intel.contacts.push(report)
  }
  intel.contacts=intel.contacts.filter(c=>s.time-c.observedAt<=CONTACT_LIFETIME||(fieldRevision2(s)&&!reportDisproved(s,c,forces))).slice(-1024)
}
/** Field rules revision 2: a last report stays on the commander's map until a
 * reporting observer of that side sees the reported cell and the reported unit
 * is no longer there. A concealed enemy that is still there is never cleared:
 * not detecting it does not prove the place empty. */
function reportDisproved(s:GameState,c:Contact,forces:FieldForce[]):boolean{
  if(forces.some(f=>f.side!==c.side&&forceKey(f)===c.key&&Math.round(f.x)===c.x&&Math.round(f.y)===c.y))return false
  const links=linksActive(s)
  return forces.some(o=>o.side===c.side&&(!links||commandLinked(o))&&observerSeesCell(s,o,c.x,c.y))
}
/** Age in seconds of the last report of enemy `key` shown to `side` as a
 * stale marker, or undefined when there is none. Classic and revision-1 field
 * states keep the 16 s report life (revision 1 drew it only with links). */
export function staleReportAge(s:GameState,side:Side,key:string):number|undefined{
  if(!fieldWorksActive(s)||!s.fieldIntel)return undefined
  if(!fieldRevision2(s)&&!linksActive(s))return undefined
  let age:number|undefined
  for(const c of s.fieldIntel.contacts)if(c.side===side&&c.key===key){const a=s.time-c.observedAt;if(a>0.05&&(age===undefined||a<age))age=a}
  if(age!==undefined&&!fieldRevision2(s)&&age>CONTACT_LIFETIME)return undefined
  return age
}
export function currentContacts(s:GameState,side:Side):Contact[]{
  return withFieldObservation(s,()=>readCurrentContacts(s,side))
}
function readCurrentContacts(s:GameState,side:Side):Contact[]{
  const forces=fieldForces(s),reports:Contact[]=[]
  for(const target of forces){
    if(target.side===side||!knownForce(s,side,target))continue
    const observer=forces.find(o=>o.side===side&&observerSeesCell(s,o,target.x,target.y))??forces.find(o=>o.side===side)
    if(observer)reports.push({side,key:forceKey(target),observerId:observer.id,x:Math.round(target.x),y:Math.round(target.y),kind:'hp'in target?'artillery':'troops',estimate:'troops'in target?Math.floor(target.troops):0,confidence:'confirmed',observedAt:s.time,deliveredAt:s.time})
  }
  return reports
}
export function knownContacts(s:GameState,side:Side,maxAge=CONTACT_LIFETIME):Contact[]{
  return (s.fieldIntel?.contacts??[]).filter(c=>c.side===side&&s.time-c.observedAt<=maxAge)
}
/** The planner receives reports, never references to authoritative enemy entities. */
export function reportedTroops(s:GameState,side:Side,current=currentContacts(s,side)){
  return [...new Map([...knownContacts(s,side),...current].map(c=>[c.key,c])).values()].filter(c=>c.kind==='troops'&&c.confidence==='confirmed')
    .map(c=>({id:c.key,x:c.x,y:c.y,troops:c.estimate}))
}
export function reportedGun(s:GameState,side:Side){
  return currentContacts(s,side).find(c=>c.kind==='artillery')??knownContacts(s,side).find(c=>c.kind==='artillery'&&c.confidence==='confirmed')
}
export function knownForce(s:GameState,side:Side,f:FieldForce):boolean{
  return f.side===side||(!concealedSmallGroup(s,f)&&fieldCanObserveCell(s,side,f.x,f.y))
}
export function shotEvidence(s:GameState,side:Side,x:number,y:number):string|undefined{
  if(!experimental(s))return undefined
  const c=knownContacts(s,side).filter(c=>c.x===x&&c.y===y).sort((a,b)=>b.observedAt-a.observedAt)[0]
  const coord=`${String.fromCharCode(65+x)}${y+1}`
  if(!c)return `Огонь по координатам ${coord}; подтверждённого донесения нет.`
  const age=s.time-c.observedAt
  return `${age>2?'Последняя известная позиция':'Донесение'} ${coord}; ${c.confidence==='confirmed'?'подтверждено':'признаки присутствия'}; наблюдатель ${c.observerId}; замечено ${c.observedAt.toFixed(1)} с; давность ${age.toFixed(1)} с.`.slice(0,240)
}
