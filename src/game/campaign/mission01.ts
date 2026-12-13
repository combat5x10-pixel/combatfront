import {experimental,fieldPath} from '@core/mechanics/mechanic1/terrain-experiment'
import type { PlayerAction } from '@core/types'
import type { GameState, Outpost } from '@core/mechanics/mechanic1/game-types'
import { deployTroops, isGroundPositionInContact } from '@core/mechanics/mechanic1/update'
import { findPath } from '@core/maps/pathfinding'

export type MissionPhase = 'deployment' | 'reserve' | 'assault' | 'withdrawal' | 'reconstitution' | 'complete' | 'failed'
export const SCOUT_SPOTS = [{x:1,y:10},{x:3,y:10},{x:6,y:10},{x:8,y:10}]
export const REAR_SPOTS = [{x:3,y:14},{x:6,y:14}]
export interface Mission01Runtime {
  revision: 2; seed: number; phase: MissionPhase; phaseAt: number; lastOrderAt: number
  staged: number; launched: number; firstContactAt: number | null; stableSince: number | null; lossBaseline: number
  target: {x:number;y:number} | null; supportIssuedAt: number | null; supportArrived: boolean
  escaped: number; pursued: boolean
}
export function createMission01(seed: number, saved?: unknown): Mission01Runtime {
  const v = saved as Mission01Runtime | null
  if (v?.revision === 2 && v.seed === seed && Object.hasOwn(PHASE_LABELS, v.phase)
    && [v.phaseAt,v.lastOrderAt,v.staged,v.launched,v.lossBaseline,v.escaped].every(n=>Number.isFinite(n)&&n>=0)
    && [v.firstContactAt,v.stableSince,v.supportIssuedAt].every(n=>n===null||Number.isFinite(n)&&n>=0)
    && Number.isInteger(v.launched) && v.launched<=2 && typeof v.supportArrived==='boolean' && typeof v.pursued==='boolean'
    && (v.target===null||Number.isInteger(v.target?.x)&&v.target.x>=0&&v.target.x<=9&&Number.isInteger(v.target.y)&&v.target.y>=0&&v.target.y<=19)) return structuredClone(v)
  return {revision:2,seed,phase:'deployment',phaseAt:0,lastOrderAt:0,staged:0,launched:0,firstContactAt:null,stableSince:null,lossBaseline:0,target:null,supportIssuedAt:null,supportArrived:false,escaped:0,pursued:false}
}
export function validMission01(saved:unknown,seed:number):boolean {
  if(!saved||typeof saved!=='object')return false
  try{return JSON.stringify(createMission01(seed,saved))===JSON.stringify(saved)}catch{return false}
}
export function missionVariant(seed:number):number {return (seed>>>0)%3}
export function defenseStatus(state:GameState, returning=false) {
  const field=state.outposts.filter(o=>o.side==='blue'&&o.ready&&o.troops>=1)
  const forward=field.filter(o=>o.y>=8&&o.y<=12&&o.troops >= (returning?1:3) && o.troops<=(returning?12:19))
  // Count distinct sectors, not exact painted cells; large supporting groups are never scouts.
  const separated:Outpost[]=[]
  for(const o of [...forward].sort((a,b)=>a.x-b.x)) if(!separated.some(a=>Math.abs(a.x-o.x)<1)) separated.push(o)
  const scouts=separated.length>=4 && Math.max(...separated.map(o=>o.x))-Math.min(...separated.map(o=>o.x))>=4
  const frontY=forward.length?forward.reduce((n,o)=>n+o.y,0)/forward.length:10
  const rear=field.filter(o=>o.y>=12&&o.y<=17&&o.y>=frontY+1.5)
  const rearTroops=rear.reduce((n,o)=>n+o.troops,0)
  const fieldTroops=field.reduce((n,o)=>n+o.troops,0)+state.columns.filter(c=>c.side==='blue').reduce((n,c)=>n+c.troops,0)
  const reserve=rearTroops >= (returning?Math.max(12,fieldTroops*.32):24)
  const pursuing=field.some(o=>o.y<8&&o.troops>2)||state.columns.some(c=>c.side==='blue'&&c.ty<8)
  const incoming=state.columns.some(c=>c.side==='blue'&&c.ty<=12)
  const heavyForward=field.some(o=>o.y<13&&o.troops>12)
  return {scouts,reserve,ready:scouts&&reserve&&(!returning||!pursuing&&!heavyForward&&!incoming),count:Math.min(4,separated.length),rearTroops}
}
function phase(r:Mission01Runtime,s:GameState,p:MissionPhase){r.phase=p;r.phaseAt=s.gameTime;r.stableSince=null}
function stable(r:Mission01Runtime,s:GameState,ready:boolean){if(!ready){r.stableSince=null;return false}r.stableSince??=s.gameTime;return s.gameTime-r.stableSince>=1}
function enter(s:GameState,r:Mission01Runtime){
  if(!r.target)return
  const axis=missionVariant(r.seed)
  const x=Math.max(0,Math.min(9,r.target.x+(axis===0?-1:axis===1?1:0)+(r.launched?1:0)))
  const troops=r.launched?5+(r.seed>>>4)%3:20+(r.seed>>>3)%3
  const path=experimental(s)?fieldPath(s.match.mapId,{col:x,row:0},{col:r.target.x,row:r.target.y},troops):findPath(s.match.mapId,{col:x,row:0},{col:r.target.x,row:r.target.y})
  if(!path||path.length<2)return
  s.columns.push({id:`red:column:${++s.nextEntitySeq.red}`,side:'red',x,y:0,tx:r.target.x,ty:r.target.y,
    troops,arrived:false,path,pathIndex:1,terrainExposure:1,connected:false,engagement:null,disengagingFromContactIds:[]})
  r.launched++
}
export function recordMissionCommand(s:GameState,r:Mission01Runtime,a:PlayerAction){
  if(a.type!=='deploy')return
  const p=a.payload as {fromY:number;toY:number;toX:number}
  if(r.phase==='assault'&&p.fromY>=12&&p.toY<=12)r.supportIssuedAt??=s.gameTime
  if((r.phase==='withdrawal'||r.phase==='reconstitution')&&p.toY<8)r.pursued=true
}
export function updateMission01(s:GameState,r:Mission01Runtime):PlayerAction[]{
  if(s.phase!=='playing'||r.phase==='complete'||r.phase==='failed')return []
  const now=s.gameTime, status=defenseStatus(s)
  const own=s.blueBases.reduce((n,o)=>n+o.troops,0)+s.outposts.filter(o=>o.side==='blue').reduce((n,o)=>n+o.troops,0)+s.columns.filter(o=>o.side==='blue').reduce((n,o)=>n+o.troops,0)
  if(own<16){phase(r,s,'failed');return []}
  if(r.phase==='deployment'&&status.scouts)phase(r,s,'reserve')
  if(r.phase==='reserve'&&stable(r,s,status.ready)){
    const scouts=s.outposts.filter(o=>o.side==='blue'&&o.ready&&o.y>=8&&o.y<=12&&o.troops<=19).sort((a,b)=>a.x-b.x)
    const idx=missionVariant(r.seed)===0?0:missionVariant(r.seed)===1?scouts.length-1:Math.floor(scouts.length/2)
    r.target={x:scouts[idx].x,y:scouts[idx].y};r.lossBaseline=s.stats.casualties.red
    phase(r,s,'assault');enter(s,r)
  }
  if(r.phase==='assault'){
    // First warning is issued on an observed approach, before the small scout is overrun.
    const near=s.columns.some(c=>c.side==='red'&&r.target&&Math.hypot(c.x-r.target.x,c.y-r.target.y)<3)
      ||s.outposts.some(o=>o.side==='red'&&isGroundPositionInContact(s,o))||s.stats.casualties.red>r.lossBaseline
    if(near)r.firstContactAt??=now
    if(r.supportIssuedAt!==null&&r.target)r.supportArrived ||=s.outposts.some(o=>o.side==='blue'&&o.troops>=12&&Math.hypot(o.x-r.target!.x,o.y-r.target!.y)<=2)
    const realContact=s.stats.casualties.red>r.lossBaseline||s.stats.casualties.blue>0
    if(realContact&&r.firstContactAt!==null&&now-r.firstContactAt>=5&&((r.supportArrived&&s.stats.casualties.red-r.lossBaseline>=4)||now-r.firstContactAt>=16||s.stats.casualties.red-r.lossBaseline>=10))phase(r,s,'withdrawal')
    else if(r.launched<2&&now-r.phaseAt>=9+(r.seed%4))enter(s,r)
    // No surviving attackers also constitutes a repelled attack, but never a pre-contact victory.
    if(realContact&&!s.outposts.some(o=>o.side==='red')&&!s.columns.some(c=>c.side==='red'))phase(r,s,'withdrawal')
  }
  if(r.phase==='withdrawal'||r.phase==='reconstitution'){
    // Cancel a following wave that has not reached contact. Re-route its existing
    // column continuously; never teleport it away or send it into a finished battle.
    for (const c of s.columns.filter(c=>c.side==='red'&&c.ty>0&&c.y<8&&!c.engagement)) {
      const x=Math.round(c.x),y=Math.round(c.y)
      const path=experimental(s)?fieldPath(s.match.mapId,{col:x,row:y},{col:x,row:0},c.troops):findPath(s.match.mapId,{col:x,row:y},{col:x,row:0})
      if(path&&path.length>1){c.path=path;c.pathIndex=1;c.tx=x;c.ty=0}
    }
    // Units leave only after physically reaching the far map edge. Escaped troops are not kills.
    s.outposts=s.outposts.filter(o=>{if(o.side==='red'&&o.y===0&&!isGroundPositionInContact(s,o)){r.escaped+=o.troops;return false}return true})
    const red=s.outposts.filter(o=>o.side==='red'&&o.ready&&o.y>0&&!o.withdrawalLocked)
    if(now-r.lastOrderAt>=.6){for(const o of red){
      const pct=isGroundPositionInContact(s,o)?75:100
      const result=deployTroops(s,o.x,o.y,o.x,0,'red',pct)
      if(result){r.lastOrderAt=now;return [{type:'deploy',payload:{fromX:o.x,fromY:o.y,toX:o.x,toY:0,percentage:pct}}]}
    }}
    const activeEnemy=s.outposts.some(o=>o.side==='red'&&o.y>=8)||s.columns.some(c=>c.side==='red'&&c.ty>=8)
    if(!activeEnemy&&r.phase==='withdrawal')phase(r,s,'reconstitution')
    if(r.phase==='reconstitution'&&stable(r,s,defenseStatus(s,true).ready))phase(r,s,'complete')
  }
  return []
}
export const PHASE_LABELS:Record<MissionPhase,string>={deployment:'01 · Развернуть опорники',reserve:'01 · Сосредоточить резерв',assault:'01 · Поддержать рубеж',withdrawal:'01 · Не преследовать',reconstitution:'01 · Восстановить оборону',complete:'01 · Район удержан',failed:'01 · Требуется новый план'}
export function missionOrder(p:MissionPhase):{title:string;text:string;help:string}{
  if(p==='deployment')return {title:'Принять район',text:'Комбат, разверните четыре опорника по 5–10 человек ближе к центру поля. За ними сосредоточьте вторую линию. Берегите людей: резерв должен успеть помочь любому опорнику.',help:'Жёлтые круги — места для опорников. Выберите 25% и протяните пальцем от базы к кругу. Зелёные круги — район сосредоточения второй линии. Соседние позиции тоже подходят.'}
  if(p==='reserve')return {title:'Передовой рубеж готов',text:'Хорошо, комбат. Теперь соберите основные силы за опорниками — в зелёной зоне. Нам нужен резерв, который быстро придёт на помощь.',help:'Выберите 100% и перетяните оставшихся на базах бойцов к зелёным кругам. Две группы по 15–20 человек — хороший резерв.'}
  if(p==='assault')return {title:'Поддержать опорник!',text:'Комбат, противник атакует передовой рубеж! Выдвигайте ближайшую тыловую группу на помощь атакованному опорнику.',help:'Выберите 100% и тяните войска из зелёной зоны к отмеченному месту боя. Остальные опорники оставьте наблюдать.'}
  return {title:'Отбились. Восстановить оборону',text:'Район удержали — молодцы! Противника не преследовать: мы не знаем, сколько их там. Укрепите опорники и верните основные силы в тыл.',help:'Оставьте на переднем крае четыре малые группы. Из усиленных позиций отведите 75% в зелёную зону. Если опорник потерян, восстановите его рядом с жёлтым кругом.'}
}
