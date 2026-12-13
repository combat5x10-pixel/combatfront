import { knownForce,experimental,fieldPath } from '../../core/mechanics/mechanic1/terrain-experiment'
import type { PlayerAction } from '@core/types'
import type { GameState, Outpost } from '@core/mechanics/mechanic1/game-types'
import { canSideObserveCell, deployTroops, fireArtillery, isGroundPositionInContact, moveArtillery } from '@core/mechanics/mechanic1/update'
import { isValidGameSnapshot } from '@core/mechanics/mechanic1/snapshot'
import { observeTroops } from '@core/mechanics/mechanic1/troop-events'
import { troopsToTier } from '@core/mechanics/mechanic1/unit-tier'
import { getMapDefinition } from '@core/maps/catalog'
import { findPath } from '@core/maps/pathfinding'
import { MISSIONS, type MissionId } from './catalog'
import { OPERATIONS, type Stage, type Wave } from './operations'
import { COMPANY_START, isCompanyMission, companyNumber } from './company'
import { createCompanyState, validCompanyState, companyTroopEvent, companyCommand, updateCompany, companyStageMet, companyChecks, type CompanyState } from './companyLogic'

export type ScenarioId=Exclude<MissionId,'01'>
export type ScenarioPhase='prepare'|'contact'|'maneuver'|'secure'|'complete'|'failed'
export interface Point {x:number;y:number}
export interface ScenarioEvent {time:number;text:string;x?:number;y?:number}
interface Directive {kind:'garrison'|'reserve'|'assault';home:Point;target:Point;stage:number;since:number;retreat:boolean}
export interface ScenarioRuntime {
  company?:CompanyState
  revision:4;mission:ScenarioId;seed:number;phase:ScenarioPhase;phaseAt:number;lastOrderAt:number
  stage:number;stageAt:number;stageHold:number;stageWaves:number;stageStartedTroops:number;completedStages:string[]
  launched:number;lastLaunchAt:number;launchedTroops:number;firstContactAt:number|null;stableSince:number|null
  retreating:boolean;escaped:number;breachSince:number|null;failure:string;events:ScenarioEvent[]
  ledger:Record<string,number>;initialCohort:number;evacuated:number;commands:number;shots:number;moves:number
  waveLedger:Record<string,number>;roles:Record<string,Directive>;observed:string[];lastUpdate:number;stalledSince:number|null
  supportIssuedAt:number|null;supportArrived:boolean;pursued:boolean;earlyContact:boolean
  lastKnownArt:(Point&{seenAt:number;source:'briefing'|'observed'})|null
  artStart:Point;artRelocations:number;observation:number;lastHintAt:number;notice:string
}
export interface ScenarioLayout {front:Point[];rear:Point[];advance:Point[];art:Point;radius:number}
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
const cell=(p:Point)=>({col:Math.round(p.x),row:Math.round(p.y)})
const bases=[{x:4,y:17},{x:5,y:17},{x:6,y:17},{x:5,y:16}]
const pointCache=new Map<string,Point>()
export function groundPoint(id:ScenarioId,desired:Point,origin:Point={x:5,y:17}):Point {
  const key=`${id}:${desired.x},${desired.y}:${Math.round(origin.x)},${Math.round(origin.y)}`
  const cached=pointCache.get(key);if(cached)return cached
  const map=getMapDefinition(MISSIONS[id].mapId)
  const candidates=map.cells.flatMap((c,i)=>c.layers.passable?[{x:i%10,y:Math.floor(i/10)}]:[])
    .filter(p=>!bases.some(b=>distance(b,p)<.5)).sort((a,b)=>distance(a,desired)-distance(b,desired)||a.y-b.y||a.x-b.x)
  const target=candidates.find(p=>findPath(map.id,cell(origin),cell(p)))
  if(!target)throw new Error(`No reachable campaign position ${id}`)
  if(pointCache.size<4096)pointCache.set(key,target)
  return target
}
export function scenarioLayout(id:ScenarioId):ScenarioLayout {
  const op=OPERATIONS[id],entries=Object.entries(op.areas),map=getMapDefinition(MISSIONS[id].mapId)
  const rear=['rear','reception'].map(k=>op.areas[k]).filter(Boolean)
  const front=entries.filter(([k])=>!['rear','reception','art'].includes(k)).slice(0,3).map(([,p])=>p)
  return {front,rear,advance:front,art:op.areas.art??{x:(map.artilleryFlankCols??[0,9])[1],y:19},radius:1.45}
}
function addPost(s:GameState,side:'blue'|'red',p:Point,troops:number,id?:string):Outpost {
  const level=troopsToTier(troops)
  const post:Outpost={id:id??`${side}:post:${++s.nextEntitySeq[side]}`,side,x:p.x,y:p.y,troops,level,range:level,size:level,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false}
  s.outposts.push(post);return post
}
export function setupScenario(s:GameState,id:ScenarioId):void {
  const def=MISSIONS[id],op=OPERATIONS[id],l=scenarioLayout(id),map=getMapDefinition(def.mapId)
  s.redBases=[];s.outposts=[];s.columns=[];s.troopPercent=25
  s.blueBases.forEach(b=>b.troops=id==='02'?32:id==='03'?32:id==='10'?48:38)
  s.blueArt.hp=def.blueArt?9:0;s.redArt.hp=def.redArt?9:0
  s.blueArt.x=(map.artilleryFlankCols??[0,9])[0];s.blueArt.y=19;s.blueArt.visible=false
  s.redArt.x=(map.artilleryFlankCols??[0,9])[1];s.redArt.y=0;s.redArt.visible=false
  if(id==='03')addPost(s,'blue',op.areas.front,40,'campaign-veres')
  if(id==='09'){addPost(s,'blue',op.areas.front,35,'campaign-group-0');addPost(s,'blue',op.areas.east,35,'campaign-group-1')}
  addPost(s,'blue',l.rear[0],id==='10'?32:20)
  op.garrisons.forEach((g,i)=>addPost(s,'red',groundPoint(id,op.areas[g.area]),g.troops,`red:garrison:${i}`))
  if(op.reserve)addPost(s,'red',op.areas[op.reserve.area],op.reserve.troops,'red:reserve:0')
  if(def.redArt)addPost(s,'red',groundPoint(id,{x:8,y:1}),10,'red:garrison:gun')
  if(isCompanyMission(id)){
    const start=COMPANY_START[id]
    s.blueBases.forEach((b,i)=>b.troops=start.bases[i]??0)
    s.outposts=s.outposts.filter(o=>o.side==='red')
    start.groups.forEach((g,i)=>addPost(s,'blue',groundPoint(id,op.areas[g.area]),g.troops,`blue:company:${i}`))
    if(def.redArt){s.redArt.x=op.areas.battery.x;s.redArt.y=op.areas.battery.y}
    if(id==='c01')addPost(s,'red',groundPoint(id,op.areas.patrol),2,'red:company-patrol')
    s.troopPercent=id==='c01'?100:25
  }
}
export const waveCount=(id:ScenarioId)=>OPERATIONS[id].stages.reduce((n,stage)=>n+stage.waves.length,0)
const validPoint=(p:Point)=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=9&&p.y>=0&&p.y<=19
const record=(v:unknown):v is Record<string,number>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length<=2048&&Object.values(v).every(n=>Number.isFinite(n)&&n>=0&&n<=1000)
export function validScenario(saved:unknown,id:ScenarioId,seed:number):saved is ScenarioRuntime {
  const r=saved as ScenarioRuntime|null,op=OPERATIONS[id]
  return !!r&&r.revision===4&&r.mission===id&&r.seed===seed&&['prepare','contact','maneuver','secure','complete','failed'].includes(r.phase)
    && (!isCompanyMission(id)||validCompanyState(r.company))
    && ['phaseAt','stageAt','stageHold','stageStartedTroops','lastOrderAt','lastLaunchAt','launchedTroops','escaped','initialCohort','evacuated','observation','lastHintAt','lastUpdate'].every(k=>Number.isFinite((r as unknown as Record<string,number>)[k])&&(r as unknown as Record<string,number>)[k]>=0)
    && [r.stage,r.stageWaves,r.launched,r.commands,r.shots,r.moves,r.artRelocations].every(n=>Number.isInteger(n)&&n>=0)
    && r.stage<op.stages.length&&r.stageWaves<=op.stages[r.stage].waves.length&&r.launched<=waveCount(id)&&r.artRelocations<=2
    && Array.isArray(r.completedStages)&&r.completedStages.length===r.stage+(r.phase==='complete'?1:0)&&r.completedStages.every((t,i)=>t===op.stages[i].title)
    && Array.isArray(r.events)&&r.events.length<=80&&r.events.every(e=>!!e&&Number.isFinite(e.time)&&e.time>=0&&typeof e.text==='string'&&e.text.length<700&&((e.x===undefined&&e.y===undefined)||validPoint(e as Point)))
    && record(r.ledger)&&record(r.waveLedger)&&Array.isArray(r.observed)&&r.observed.every(k=>typeof k==='string'&&!!op.areas[k])
    && !!r.roles&&typeof r.roles==='object'&&!Array.isArray(r.roles)&&Object.keys(r.roles).length<=2048&&Object.values(r.roles).every(d=>!!d&&['garrison','reserve','assault'].includes(d.kind)&&validPoint(d.home)&&validPoint(d.target)&&Number.isInteger(d.stage)&&d.stage>=0&&d.stage<=r.stage&&Number.isFinite(d.since)&&d.since>=0&&typeof d.retreat==='boolean')
    && [r.retreating,r.supportArrived,r.pursued,r.earlyContact].every(v=>typeof v==='boolean')&&typeof r.failure==='string'&&typeof r.notice==='string'
    && [r.firstContactAt,r.stableSince,r.breachSince,r.supportIssuedAt,r.stalledSince].every(n=>n===null||Number.isFinite(n)&&n>=0)
    && validPoint(r.artStart)&&(r.lastKnownArt===null||validPoint(r.lastKnownArt)&&Number.isFinite(r.lastKnownArt.seenAt)&&r.lastKnownArt.seenAt>=0&&['briefing','observed'].includes(r.lastKnownArt.source))
}
export function validScenarioSnapshot(saved:unknown,id:ScenarioId,seed:number,snapshot:unknown):boolean {
  if(!validScenario(saved,id,seed)||!isValidGameSnapshot(snapshot,true))return false
  const s=snapshot as GameState,r=saved,eps=1e-5
  if(s.match.mapId!==MISSIONS[id].mapId||s.match.seed!==seed)return false
  const times=[r.phaseAt,r.stageAt,r.lastOrderAt,r.lastLaunchAt,r.lastHintAt,r.lastUpdate,r.firstContactAt,r.stableSince,r.breachSince,r.supportIssuedAt,r.stalledSince,r.lastKnownArt?.seenAt??0,...r.events.map(e=>e.time),...Object.values(r.roles).map(d=>d.since)]
  if(times.some(t=>t!==null&&t>s.gameTime+eps))return false
  const initial=id==='03'?40:id==='09'?70:0
  if(r.initialCohort!==initial||r.evacuated>initial+eps)return false
  const units=new Map([...s.blueBases,...s.outposts,...s.columns].map(o=>[o.id,o]))
  if(r.company&&Object.entries(r.company.rearGuards).some(([key,n])=>{const u=units.get(key);return !u||u.side!=='blue'||n>u.troops+eps}))return false
  return [r.ledger,r.waveLedger].every((ledger,i)=>Object.entries(ledger).every(([key,n])=>{const u=units.get(key);return !!u&&u.side===(i===0?'blue':'red')&&n<=u.troops+eps}))
    && Object.values(r.ledger).reduce((a,b)=>a+b,0)+r.evacuated<=initial+eps
}
export function createScenario(s:GameState,id:ScenarioId,seed:number,saved?:unknown):ScenarioRuntime {
  if(saved!=null&&!validScenarioSnapshot(saved,id,seed,s))throw new Error('Campaign save does not match operation')
  const ledger:Record<string,number>={},roles:Record<string,Directive>={}
  s.outposts.filter(o=>o.side==='blue'&&o.id.startsWith('campaign-')).forEach(o=>ledger[o.id]=o.troops)
  s.outposts.filter(o=>o.side==='red').forEach(o=>roles[o.id]={kind:o.id.includes('reserve')?'reserve':'garrison',home:{x:o.x,y:o.y},target:{x:o.x,y:o.y},stage:0,since:0,retreat:false})
  const r:ScenarioRuntime=saved!=null?structuredClone(saved as ScenarioRuntime):{
    revision:4,mission:id,seed,phase:'prepare',phaseAt:0,lastOrderAt:0,stage:0,stageAt:0,stageHold:0,stageWaves:0,stageStartedTroops:0,completedStages:[],
    launched:0,lastLaunchAt:0,launchedTroops:0,firstContactAt:null,stableSince:null,retreating:false,escaped:0,breachSince:null,failure:'',events:[],ledger,waveLedger:{},roles,observed:[],lastUpdate:s.gameTime,stalledSince:null,
    initialCohort:Object.values(ledger).reduce((a,b)=>a+b,0),evacuated:0,commands:0,shots:0,moves:0,supportIssuedAt:null,supportArrived:false,pursued:false,earlyContact:false,
    lastKnownArt:id==='06'?{x:s.redArt.x,y:s.redArt.y,seenAt:0,source:'briefing'}:null,artStart:{x:s.blueArt.x,y:s.blueArt.y},artRelocations:0,observation:0,lastHintAt:0,notice:OPERATIONS[id].stages[0].radio,
    ...(isCompanyMission(id)?{company:createCompanyState(s)}:{}),
  }
  observeTroops(s,e=>{
    companyTroopEvent(s,r,e)
    for(const book of [r.ledger,r.waveLedger]){
      if(e.type==='transfer'){
        const source=book[e.fromId]??0
        if(source>0&&e.sourceBefore>0){const moved=source*Math.min(1,e.troops/e.sourceBefore);book[e.fromId]=Math.max(0,source-moved);book[e.toId]=(book[e.toId]??0)+moved;if(book[e.fromId]<1e-8)delete book[e.fromId]}
      }else if(book[e.id]){book[e.id]*=e.before>0?e.after/e.before:0;if(book[e.id]<1e-8)delete book[e.id]}
    }
    if(e.type==='transfer'){
      const from=r.roles[e.fromId],to=r.roles[e.toId]
      // A remnant returning from an earlier wave cannot make a fresh assault retreat.
      if(from&&(!to||from.kind==='assault'&&(to.kind!=='assault'||from.stage>to.stage||from.stage===to.stage&&!from.retreat)))r.roles[e.toId]={...from}
    }
  })
  if(saved==null)event(s,r,`Этап 1: ${OPERATIONS[id].stages[0].title}`)
  return r
}
function event(s:GameState,r:ScenarioRuntime,text:string,p?:Point){r.events.push({time:s.gameTime,text,...(p?{x:p.x,y:p.y}:{})});if(r.events.length>80)r.events.shift()}
function fail(s:GameState,r:ScenarioRuntime,text:string){r.failure=text;r.phase='failed';r.phaseAt=s.gameTime;event(s,r,text)}
const friendly=(s:GameState)=>s.outposts.filter(o=>o.side==='blue'&&o.ready&&o.troops>=1)
const enemy=(s:GameState)=>[...s.outposts,...s.columns].filter(o=>o.side==='red'&&o.troops>=1)
const allBlue=(s:GameState)=>[...s.blueBases,...s.outposts,...s.columns].filter(o=>o.side==='blue')
export function areaControl(s:GameState,p:Point,min=6):boolean {
  return friendly(s).filter(o=>distance(o,p)<=1.45).reduce((n,o)=>n+o.troops,0)>=min
    && !enemy(s).some(o=>distance(o,p)<=1.15&&o.troops>=3)
}
export function scenarioStatus(s:GameState,r:ScenarioRuntime){
  const op=OPERATIONS[r.mission],l=scenarioLayout(r.mission),own=friendly(s),goal=op.stages[r.stage]
  const front=l.front.filter(p=>areaControl(s,p,3)).length
  const rear=own.filter(o=>l.rear.some(p=>distance(o,p)<=l.radius)).reduce((n,o)=>n+o.troops,0)
  const threat=enemy(s).filter(o=>o.y>=14).reduce((n,o)=>n+o.troops,0)
  const unopposedThreat=enemy(s).filter(o=>o.y>=14&&('path'in o?!o.engagement&&!own.some(p=>distance(p,o)<=1.5):!isGroundPositionInContact(s,o))).reduce((n,o)=>n+o.troops,0)
  const force=allBlue(s).reduce((n,o)=>n+o.troops,0),aliveCohort=Object.values(r.ledger).reduce((a,b)=>a+b,0)
  const artReady=s.blueArt.hp>0&&!s.blueArt.moving&&!s.blueArt.suppressed&&s.blueArt.redeployTimer<=0&&distance(s.blueArt,l.art)<=1.1
  const remaining=enemy(s).reduce((n,o)=>n+o.troops,0)
  const waveActive=Object.entries(r.waveLedger).reduce((n,[id,troops])=>n+(r.roles[id]?.retreat&&s.outposts.some(o=>o.id===id&&o.y<3)?0:troops),0)
  const defended=r.stageWaves>=goal.waves.length&&(goal.ignoreWaves===true||waveActive<3)
  const controlled=(goal.control??[]).filter(k=>areaControl(s,op.areas[k],goal.min??6))
  const recon=(goal.recon??[]).filter(k=>r.observed.includes(k))
  return {front,rear,advanced:controlled.length>0,threat,unopposedThreat,force,aliveCohort,artReady,remaining,waveActive,defended,controlled,recon}
}
function newColumn(s:GameState,side:'blue'|'red',from:Point,to:Point,troops:number):string|null {
  const path=experimental(s)?fieldPath(s.match.mapId,cell(from),cell(to),troops):findPath(s.match.mapId,cell(from),cell(to));if(!path||path.length<2)return null
  const id=`${side}:column:${++s.nextEntitySeq[side]}`
  s.columns.push({id,side,...from,tx:to.x,ty:to.y,troops,arrived:false,path,pathIndex:1,terrainExposure:1,connected:false,engagement:null,disengagingFromContactIds:[]})
  return id
}
function enterWave(s:GameState,r:ScenarioRuntime,w:Wave):boolean {
  const op=OPERATIONS[r.mission],map=getMapDefinition(s.match.mapId)
  // A variant changes the planned axis; observation still gates later enemy reactions.
  let key=w.target
  if(r.seed%3===1&&op.areas.left&&op.areas.right){if(key==='left')key='right';else if(key==='right')key='left'}
  const target=op.areas[key],edge=w.edge??'north',candidates:Point[]=[]
  const variation=(r.seed+r.stage*7+r.stageWaves*11)>>>0
  const entryX=Math.max(0,Math.min(9,target.x+[-3,0,3][variation%3]))
  if(edge==='north')for(let x=0;x<10;x++)candidates.push({x,y:0})
  else for(let y=4;y<=11;y++)candidates.push({x:edge==='east'?9:0,y})
  candidates.sort((a,b)=>edge==='north'?Math.abs(a.x-entryX)-Math.abs(b.x-entryX):distance(a,target)-distance(b,target))
  // Try the authored edge first; only then fall back when a river disconnects it.
  for(let x=0;x<10;x++)candidates.push({x,y:0})
  for(const start of candidates){
    if(!map.cells[start.y*10+start.x].layers.passable)continue
    const troops=w.troops+variation%3,id=newColumn(s,'red',start,target,troops)
    if(!id)continue
    r.roles[id]={kind:'assault',home:start,target,stage:r.stage,since:s.gameTime,retreat:false};r.waveLedger[id]=troops
    r.stageWaves++;r.stageStartedTroops+=troops;r.launched++;r.launchedTroops+=troops;r.lastLaunchAt=s.gameTime;r.lastOrderAt=s.gameTime
    return true
  }
  return false
}
function addRelief(s:GameState,r:ScenarioRuntime,troops:number):void {
  const target=OPERATIONS[r.mission].areas.rear
  for(const x of [3,7,5,8,1])if(newColumn(s,'blue',groundPoint(r.mission,{x,y:19}),target,troops)){
    event(s,r,`Выделенный резерв — ${troops} бойцов — входит в район с тыла.`,target);return
  }
}
function evacuate(s:GameState,r:ScenarioRuntime):void {
  if(!r.initialCohort)return
  const l=scenarioLayout(r.mission)
  for(const o of [...s.outposts]){
    if(o.side!=='blue'||!o.ready||!r.ledger[o.id]||isGroundPositionInContact(s,o)||!l.rear.some(p=>distance(o,p)<=l.radius))continue
    const count=Math.min(o.troops,r.ledger[o.id]);r.evacuated+=count;delete r.ledger[o.id];o.troops=Math.max(0,o.troops-count)
    if(o.troops<1)s.outposts=s.outposts.filter(x=>x!==o)
    event(s,r,`В район приёма выведено ${Math.floor(r.evacuated)} из ${r.initialCohort} бойцов исходных групп.`,o)
  }
}
function retargetRetreat(s:GameState,r:ScenarioRuntime):void {
  for(const c of s.columns.filter(c=>c.side==='red')){
    const role=r.roles[c.id];if(!role?.retreat||c.engagement||distance({x:c.tx,y:c.ty},role.home)<.5)continue
    const path=experimental(s)?fieldPath(s.match.mapId,cell(c),cell(role.home),c.troops):findPath(s.match.mapId,cell(c),cell(role.home))
    if(path&&path.length>1){c.path=path;c.pathIndex=1;c.tx=role.home.x;c.ty=role.home.y}
  }
  s.outposts=s.outposts.filter(o=>{
    const role=r.roles[o.id]
    if(o.side==='red'&&role?.retreat&&distance(o,role.home)<1.1&&!isGroundPositionInContact(s,o)){
      r.escaped+=o.troops;delete r.waveLedger[o.id];delete r.roles[o.id];return false
    }
    return true
  })
}
function enemyOrder(s:GameState,r:ScenarioRuntime):PlayerAction[] {
  const now=s.gameTime,cadence=Number(companyNumber(r.mission))>=7?3:3.5
  if(now-r.lastOrderAt<cadence)return []
  const seen:Array<Point&{troops:number}>=[...s.blueBases,...s.outposts,...s.columns].filter(o=>o.side==='blue'&&o.troops>0&&knownForce(s,'red',o))
  if(s.blueArt.hp>0&&knownForce(s,'red',s.blueArt))seen.push({...s.blueArt,troops:30})
  const art=s.redArt
  if(art.hp>0){
    if(!isCompanyMission(r.mission)&&(seen.some(o=>distance(o,art)<5)||art.hp<7)&&r.artRelocations<2&&!art.moving&&!art.suppressed){
      const [left,right]=getMapDefinition(s.match.mapId).artilleryFlankCols??[0,9]
      // Second displacement uses a flank corridor instead of returning to the old gun position.
      const x=r.artRelocations===0?left:(art.x<5?left:right),y=r.artRelocations===0?0:3
      if(moveArtillery(s,'red',x,y)){r.lastOrderAt=now;r.artRelocations++;return [{type:'art_move',payload:{toX:x,toY:y}}]}
    }
    const target=[...seen].sort((a,b)=>b.troops-a.troops)[0]
    if(target&&r.firstContactAt!==null&&now-r.firstContactAt>4&&fireArtillery(s,'red',Math.round(target.x),Math.round(target.y))){r.lastOrderAt=now;return [{type:'artillery',payload:{toX:Math.round(target.x),toY:Math.round(target.y)}}]}
  }
  const movable=s.outposts.filter(o=>o.side==='red'&&o.ready&&o.troops>=1&&!o.withdrawalLocked).sort((a,b)=>b.troops-a.troops)
  for(const source of movable){
    const role=r.roles[source.id];if(!role||role.kind==='garrison')continue
    const contact=isGroundPositionInContact(s,source)
    if(contact&&!role.retreat)continue
    const nearest=[...seen].sort((a,b)=>distance(a,source)-distance(b,source))[0]
    if(role.kind==='reserve'&&(!nearest||distance(nearest,role.home)>8))continue
    if(!role.retreat&&nearest&&distance(nearest,source)<=source.range+.1)continue
    const desired=role.retreat?role.home:nearest??role.target
    let target=groundPoint(r.mission,desired,source)
    if(distance(source,target)<1.1){
      if(role.kind==='reserve'||role.retreat)continue
      target=groundPoint(r.mission,{x:target.x,y:Math.min(18,target.y+2)},source)
      if(distance(source,target)<1.1)continue
    }
    const percentage=contact?75:100
    if(deployTroops(s,source.x,source.y,target.x,target.y,'red',percentage)){r.lastOrderAt=now;return [{type:'deploy',payload:{fromX:source.x,fromY:source.y,toX:target.x,toY:target.y,percentage}}]}
  }
  // Empty decisions still consume time; the AI never scans and issues orders at frame rate.
  r.lastOrderAt=now
  return []
}
export function recordScenarioCommand(s:GameState,r:ScenarioRuntime,a:PlayerAction):void {
  companyCommand(s,r,a)
  r.commands++
  const p=a.payload as {fromX:number;fromY:number;toX:number;toY:number;percentage:number}
  if(a.type==='artillery'){r.shots++;if(r.shots<=2)event(s,r,'Приказ батарее: огонь по указанным координатам.',{x:p.toX,y:p.toY})}
  if(a.type==='art_move'){r.moves++;event(s,r,'Батарея получила приказ на передислокацию.',{x:p.toX,y:p.toY})}
  if(a.type==='deploy'&&p.fromY>=12&&p.toY<12){r.supportIssuedAt??=s.gameTime;if(r.supportIssuedAt===s.gameTime)event(s,r,'Резерв введён на передний рубеж.',{x:p.toX,y:p.toY})}
  if(a.type==='deploy'&&p.toY>p.fromY&&p.percentage<100&&r.initialCohort)event(s,r,`Отход ${p.percentage}% группы. Оставшееся прикрытие продолжает задачу.`,{x:p.fromX,y:p.fromY})
}
function stageMet(s:GameState,r:ScenarioRuntime,goal:Stage):boolean {
  const st=scenarioStatus(s,r)
  const rescued=r.initialCohort>0&&r.evacuated>=r.initialCohort*(r.mission==='03'?.6:.65)-.01&&st.aliveCohort<.1
  return st.controlled.length>=(goal.count??goal.control?.length??0)&&st.recon.length===(goal.recon?.length??0)
    && companyStageMet(s,r,goal)
    && (!goal.rear||st.rear>=goal.rear)&&(!goal.relocate||st.artReady)&&(!goal.evacuate||rescued)&&(!goal.battery||s.redArt.hp<=0)
    && (isCompanyMission(r.mission)||st.unopposedThreat<12)
}
export function updateScenario(s:GameState,r:ScenarioRuntime):PlayerAction[]{
  if(r.phase==='complete'||r.phase==='failed'||s.phase!=='playing')return []
  const now=s.gameTime,id=r.mission,op=OPERATIONS[id],goal=op.stages[r.stage],dt=Math.min(.25,Math.max(0,now-r.lastUpdate));r.lastUpdate=now
  updateCompany(s,r,dt)
  evacuate(s,r)
  const st=scenarioStatus(s,r)
  if(isCompanyMission(id)&&op.stages.some(g=>g.capture)&&s.redArt.hp<=0&&s.redArt.neutralizedBy!=='capture'){fail(s,r,'Орудие уничтожено. Приказ требовал захватить его пехотой. Начните эпизод заново.');return []}
  if(MISSIONS[id].blueArt&&s.blueArt.hp<=0){fail(s,r,'Своя батарея потеряна. Операция остановлена: прикройте её в новой попытке.');return []}
  if(r.initialCohort&&st.aliveCohort+r.evacuated+1e-6<r.initialCohort*(id==='03'?.6:.65)){fail(s,r,'Слишком велики потери исходных групп. Резерв не заменяет людей, которых требовалось вывести.');return []}
  if(st.force<1){fail(s,r,'Пехоты для продолжения операции не осталось. Батарея уцелела, но удерживать районы и вести разведку больше некому. Начните эпизод заново или выберите другой вариант.');return []}
  // Control circles can overlap each other and the rear area. Use a conservative
  // lower bound: never call a feasible overlapping deployment impossible.
  const required=Math.max(goal.control?.length?(goal.min??6):0,goal.rear??0,goal.mass??0,goal.returnTroops??0,1)
  if(st.force+1e-6<required&&id!=='08'&&!stageMet(s,r,goal)){
    r.stalledSince??=now
    if(now-r.stalledSince>12){fail(s,r,`Для оставшейся задачи нужны силы удержания и резерва. Осталось ${Math.floor(st.force)} бойцов — задача уже невыполнима. Повторите эпизод с другим распределением сил.`);return []}
  }else r.stalledSince=null
  const visible=enemy(s).filter(o=>knownForce(s,'blue',o))
  if(visible.length&&r.firstContactAt===null){r.firstContactAt=now;r.earlyContact=visible.some(o=>'path'in o||!isGroundPositionInContact(s,o));event(s,r,'Первый подтверждённый контакт с противником.',visible[0])}
  for(const key of Object.keys(op.areas)){if(canSideObserveCell(s,'blue',op.areas[key].x,op.areas[key].y)&&!r.observed.includes(key)){r.observed.push(key);event(s,r,`Разведан район: ${op.areas[key].name}.`,op.areas[key])}}
  if(s.redArt.hp>0&&s.redArt.visible)r.lastKnownArt={x:s.redArt.x,y:s.redArt.y,seenAt:now,source:'observed'}
  if(!isCompanyMission(id)&&st.unopposedThreat>=16){r.breachSince??=now;if(now-r.breachSince>=25){fail(s,r,'Противник закрепился в незащищённом тыловом районе. Верните резерв к угрожаемому подходу в новой попытке.');return []}}else r.breachSince=null
  const cadence=Number(companyNumber(id))>=7?3:3.5,w=goal.waves[r.stageWaves]
  let spawned=false
  if(w&&now-r.stageAt>=w.delay&&now-r.lastOrderAt>=cadence)spawned=enterWave(s,r,w)
  const live=Object.entries(r.waveLedger).reduce((n,[,v])=>n+v,0)
  if(r.stageWaves>=goal.waves.length&&goal.waves.length&&((r.stageStartedTroops>0&&live<r.stageStartedTroops*.45)||now-r.lastLaunchAt>65)){
    for(const role of Object.values(r.roles))if(role.kind==='assault'&&role.stage===r.stage)role.retreat=true
  }
  retargetRetreat(s,r)
  const met=stageMet(s,r,goal),hold=goal.hold??2
  if(met)r.stageHold=Math.min(hold,r.stageHold+dt);else r.stageHold=Math.max(0,r.stageHold-dt*2)
  if(met&&r.stageHold>=hold&&scenarioStatus(s,r).defended){
    if(goal.disengage&&r.company&&r.company.withdrawals===0)event(s,r,'Противник больше не сковывает наши силы. Путь для манёвра открыт; прикрытие оставлять уже не требуется.')
    event(s,r,`Выполнено: ${goal.title}.`);r.completedStages.push(goal.title)
    if(r.stage===op.stages.length-1){r.phase='complete';r.phaseAt=now;event(s,r,'Все этапы операции выполнены. Подготовлен разбор.');return []}
    for(const role of Object.values(r.roles))if(role.kind==='assault'&&!goal.ignoreWaves)role.retreat=true
    r.stage++;r.stageAt=now;r.phaseAt=now;r.phase=r.stage===op.stages.length-1?'secure':'maneuver';r.stageHold=0;r.stageWaves=0;r.stageStartedTroops=0;r.waveLedger={};r.stableSince=null
    const next=op.stages[r.stage];r.notice=next.radio;event(s,r,`Новая задача: ${next.title}.`)
    if(next.relief)addRelief(s,r,next.relief)
  }
  return spawned?[]:enemyOrder(s,r)
}
export function scenarioCoach(s:GameState,r:ScenarioRuntime):{text:string;detail:string;source?:Point;target?:Point;percent:number;tap?:boolean}{
  const op=OPERATIONS[r.mission],goal=op.stages[r.stage],st=scenarioStatus(s,r)
  const own=friendly(s),sources=[...s.blueBases,...own].filter(o=>o.troops>=8).sort((a,b)=>b.troops-a.troops)
  const title=`${r.stage+1}/${op.stages.length} · ${goal.title}`
  if(r.company){
    const pending=companyChecks(s,r,goal).find(([done])=>!done)
    if(pending)return {text:title,detail:pending[1],percent:goal.disengage?75:goal.smallRecon?25:s.troopPercent}
  }
  if(r.breachSince!==null)return {text:'Прорыв в тыловой район',detail:`До закрепления врага ${Math.max(0,Math.ceil(25-(s.gameTime-r.breachSince)))} с. Перехватите его резервом.`,percent:100}
  if(r.mission==='09'&&r.stage>=1&&st.aliveCohort>=.1){
    const group=own.filter(o=>(r.ledger[o.id]??0)>0).sort((a,b)=>b.troops-a.troops)[0]
    if(group){const locked=group.withdrawalLocked||isGroundPositionInContact(s,group)&&Math.floor(group.troops*.75)<1
      return {text:`${title} · принято ${Math.floor(r.evacuated)}/70`,detail:locked?'Прикрытие ещё в контакте. Подведите поддержку; потеря исходных групп сорвёт перегруппировку.':'Выход уже разрешён. Отводите исходные группы сейчас, одновременно прикрывая лесной коридор.',source:locked?sources.find(o=>o.id!==group.id):group,target:locked?group:scenarioLayout(r.mission).rear.sort((a,b)=>distance(a,group)-distance(b,group))[0],percent:locked?100:isGroundPositionInContact(s,group)?75:100}
    }
  }
  const missingRecon=(goal.recon??[]).find(k=>!r.observed.includes(k))
  if(missingRecon)return {text:title,detail:`Разведайте: ${op.areas[missingRecon].name}. ${op.areas[missingRecon].value}`,source:sources[0],target:op.areas[missingRecon],percent:25}
  if(st.controlled.length<(goal.count??goal.control?.length??0)){
    const key=(goal.control??[]).find(k=>!st.controlled.includes(k))!
    return {text:title,detail:`Удержите «${op.areas[key].name}»: от ${goal.min??6} бойцов в районе. ${op.areas[key].value}`,source:sources[0],target:op.areas[key],percent:50}
  }
  if(goal.relocate&&!st.artReady)return {text:title,detail:s.blueArt.suppressed?'Батарея в контакте: сначала прикройте её пехотой.':'Нажмите бирюзовый район. Дождитесь развёртывания батареи.',target:scenarioLayout(r.mission).art,percent:100,tap:true}
  if(goal.evacuate&&st.aliveCohort>=.1){
    const group=own.find(o=>(r.ledger[o.id]??0)>0),locked=!!group&&(group.withdrawalLocked||isGroundPositionInContact(s,group)&&Math.floor(group.troops*.75)<1)
    return {text:`${title} · вышли ${Math.floor(r.evacuated)}/${r.initialCohort}`,detail:locked?'Прикрытие сковано: подведите поддержку, чтобы разорвать контакт.':'Выведите уцелевшие исходные группы в зелёные районы. При контакте — по частям.',source:locked?sources.find(o=>o.id!==group.id):group,target:locked?group:scenarioLayout(r.mission).rear[0],percent:locked?100:group&&isGroundPositionInContact(s,group)?75:100}
  }
  if(goal.battery&&s.redArt.hp>0)return {text:title,detail:r.lastKnownArt?`Последняя позиция батареи: ${Math.floor(s.gameTime-r.lastKnownArt.seenAt)} с назад. Проверьте её новой разведкой.`:'Найдите батарею за обороной. Соседние высоты могут закрывать обзор.',percent:25}
  if(goal.rear&&st.rear<goal.rear)return {text:title,detail:`Верните силы в зелёный тыл: ${Math.floor(st.rear)}/${goal.rear}.`,source:sources.find(o=>o.y<13)??sources[0],target:op.areas.rear,percent:50}
  return {text:title,detail:st.defended?`Закрепление: ${Math.min(Math.floor(r.stageHold),goal.hold??2)}/${goal.hold??2} с. ${goal.help}`:'Задача удержания продолжается. Следите за новыми контактами и поддерживайте рубеж.',percent:s.troopPercent}
}
