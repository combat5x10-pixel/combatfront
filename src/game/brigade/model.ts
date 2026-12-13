import {hasGroundForces} from '../../core/mechanics/mechanic1/battle-limits'
import {BRIGADE_TACTICAL_RULES} from './policy'
import {brigadeGameSpeed,brigadeSpeedChoices,type BrigadeGameSpeed} from './speed'
import {applyBrigadeArtilleryCommand,createBrigadeArtilleryState,tickBrigadeArtilleryAI,type BrigadeArtilleryState,type BrigadeFireCommand} from './artillery'
import type {Doctrine} from './briefing'
import { knownForce, concealedSmallGroup } from '../../core/mechanics/mechanic1/terrain-experiment'
import type {EnemyProfile,EnemyAdvice} from '../../core/enemy-ai'
import { initializeBriefings, type BriefingProfile } from './briefing'
import type { Side, GridCell } from '../../core/types'
import type { GameState, Outpost, Base } from '../../core/mechanics/mechanic1/game-types'
import { initGameState } from '../../core/mechanics/mechanic1/init'
import { createLegacyMatchConfig } from '../../core/match'
import { updateGameState, deployTroops, fireArtillery, moveArtillery } from '../../core/mechanics/mechanic1/update'
import { getMapCell } from '../../core/maps/terrain'
import { armyStrength } from '../../core/mechanics/mechanic1/army-strength'
import { type TrainingDifficulty } from '../../core/training'
import { brigadeMapId } from './terrain'
import { insideDefense } from './defense'
import worldSpawns from './world-spawns.json'
import { canonicalIndex } from './world'
import { tickBattalion } from './battalion-ai'
import { ensureBrigadeRecording, beforeBrigadeStep, recordBrigadeStep, recordBrigadeCommand, recordBattalionActions, type BrigadeRecording } from './debrief'
import { tickCommander, type CommanderCtx } from './commander-ai'
import { brigadeRoadOptions } from './road-logistics'
import { observeLogistics, tickLogistics, prepareConvoy, requestTransfer, cancelTransfer, rerouteTransfer, cancelConvoy, rerouteConvoy, taskReadyAmount, type TransferTask, type RoadConvoy } from './logistics'

export const FRONT_SIZES = [3, 5, 7, 9] as const
export type FrontSize = typeof FRONT_SIZES[number]
export type OrderKind = 'defend' | 'reserve' | 'attack' | 'retreat'
export const sectorTroopChoices = [100, 200, 300] as const
export const brigadeReserveChoices = [500, 1000, 1500] as const
export interface BrigadeConfig { defenseRules?:1|2; gameSpeed?:BrigadeGameSpeed; speedRules?:2; startingSectorTroops?:typeof sectorTroopChoices[number]; startingReserve?:typeof brigadeReserveChoices[number]; tacticalRules?:typeof BRIGADE_TACTICAL_RULES; terrainRules?:1|2; logisticsRules?:1; reserveIntakeRules?:1; artilleryRules?:1; artilleryMobility?:1; count: FrontSize; seed: number; difficulty: TrainingDifficulty; officers: 'ai' | 'people'; enemyProfile?:EnemyProfile; worldLayout?:2; briefings?:Partial<Record<Side,BriefingProfile>> }
export interface BrigadeOrder { assemblyId?: number; kind: OrderKind; from: GridCell; to: GridCell; percent: number; at: number; amount?: number; path?: GridCell[]; shape?: 'line' | 'area'; radius?: number }
export type SectorSignal = 'normal' | 'danger' | 'critical'
export interface Logistics { kind: 'withdraw' | 'transfer'; target: number; amount: number; exit: GridCell; ready: boolean; cohort?: Record<string,number> }
export interface Sector {
  operations?:Partial<Record<Side,import('../../../shared/operations.mjs').Operation>>
  operationProgress?:Partial<Record<Side,import('./operations').OperationProgress>>
  game: GameState
  orders: Record<Side, Partial<Record<OrderKind, BrigadeOrder>>>
  logistics: Partial<Record<Side, Logistics>>
  nextAction: Record<Side, number>
  signals?: Partial<Record<Side, SectorSignal>>
  doctrine?: Partial<Record<Side,Doctrine>>
  assaults?: Partial<Record<Side,{at:number;remaining:number;sources:string[];startedAt?:number;impactBaseline?:number;scoutId?:string;scoutReportAt?:number}>>
  friendlyAdvice?:{plan:EnemyAdvice;until:number}
  enemyAdvice?:{plan:EnemyAdvice;until:number}
  rearSecurity?:Partial<Record<Side,import('./rear-security').RearSecurityMemory>>
  rearThreat?:Partial<Record<Side,{until:number;axis:number;force:number}>>
  searchedGunCells?:Partial<Record<Side,string[]>>
}
export interface Convoy extends RoadConvoy {}
export interface BrigadeNotice { id: number; side: Side; sector: number; text: string; time: number }
export interface BrigadeState {
  logisticsArrivals?: import('./logistics').LogisticsArrival[]
  logisticsIntents?: Record<string,string>
  brigadeArtillery?: BrigadeArtilleryState
  revision: 1; config: BrigadeConfig; time: number; tick: number; sectors: Sector[]
  reserve: Record<Side, number[]>; convoys: Convoy[]; transfers?: TransferTask[]; notices: BrigadeNotice[]; sequence: number
  winner: Side | 'draw' | null; endReason?: 'exhausted'; lostSectors: number[]; nextCommander: number
  enemyMainEffort?:{sector:number;until:number}
  commanderBots?: Partial<Record<Side, CommanderCtx>>
  recording?: BrigadeRecording
}
export interface BrigadeSeat { side: Side; sector: number } // -1 is commander
export type BrigadeCommand =
 | BrigadeFireCommand
 | { type: 'order'; sector: number; kind: OrderKind; from: GridCell; to: GridCell; percent: number; amount?: number; path?: GridCell[]; shape?: 'line' | 'area'; radius?: number }
 | { type: 'clear'; sector: number; kind?: OrderKind }
 | { type: 'signal'; sector: number; level: SectorSignal }
 | { type: 'reinforce' | 'rear'; from: number; to: number; amount: number }
 | { type: 'withdraw' | 'transfer'; sector: number; to: number; percent: number; amount?: number; sourceId?: string }
 | { type: 'cross'; sector: number } // legacy clients; crossings now happen automatically
 | { type: 'cancel-transfer'; taskId: number }
 | { type: 'reroute-transfer'; taskId: number; percent?:number; amount?:number; requestId?:string; kind: 'withdraw'|'transfer'; to: number }
 | { type: 'cancel-convoy'; convoyId: number }
 | { type: 'reroute-convoy'; convoyId: number; percent?:number; amount?:number; requestId?:string; kind: 'rear'|'reinforce'; to: number }
 | { type: 'deploy'; sector: number; from: GridCell; to: GridCell; percent: number }
 | { type: 'fire' | 'artillery'; sector: number; to: GridCell }

export const initialReserve = (count: FrontSize): number => 50 * (count + 1)
export const sectorNumber = (index: number, count=9): string => String(canonicalIndex(index,count) + 1).padStart(2, '0')
export const basesOf = (g: GameState, side: Side): Base[] => side === 'blue' ? g.blueBases : g.redBases
export const artOf = (g: GameState, side: Side) => side === 'blue' ? g.blueArt : g.redArt
const validCell = (p:GridCell): boolean => !!p && Number.isInteger(p.col) && Number.isInteger(p.row) && p.col>=0 && p.col<10 && p.row>=0 && p.row<20
export function createBrigade(config: BrigadeConfig, legacy=false): BrigadeState {
  if(!legacy){
    const speed=config.gameSpeed===undefined?1:config.gameSpeed
    if(!brigadeSpeedChoices.includes(speed as typeof brigadeSpeedChoices[number])||(config.speedRules!==undefined&&config.speedRules!==2))throw new Error('Неверная скорость игры')
    if(speed!==1)config={...config,speedRules:2}
  }
  if(brigadeGameSpeed(config)===1&&Object.hasOwn(config,'gameSpeed')){const {gameSpeed,...original}=config;config=original}
  if(!legacy&&config.gameSpeed===undefined&&Object.hasOwn(config,'speedRules')){const {speedRules,...original}=config;config=original}
  if(!legacy)config={...config,defenseRules:2,tacticalRules:BRIGADE_TACTICAL_RULES,terrainRules:2,logisticsRules:1,reserveIntakeRules:1,artilleryRules:1,artilleryMobility:1}
  if (!FRONT_SIZES.includes(config.count)) throw new Error('Неверное число районов')
  const central = Math.floor(config.count / 2)
  const reserve = () => Array.from({length:config.count},(_,i)=>i===central ? (config.startingReserve ?? initialReserve(config.count)):0)
  const state:BrigadeState={revision:1, config, time:0, tick:0, sequence:0, winner:null, lostSectors:[], nextCommander:12,
    reserve:{blue:reserve(),red:reserve()},convoys:[],transfers:[],notices:[],
    sectors:Array.from({length:config.count},(_,i)=>({
      game:createDistrictGame(i,config),
      orders:{blue:{},red:{}}, logistics:{}, signals:{blue:'normal',red:'normal'}, nextAction:{blue:3+i*.23,red:3+i*.23},
    })),
  }
  if(config.artilleryRules===1)state.brigadeArtillery=createBrigadeArtilleryState()
  initializeBriefings(state);ensureBrigadeRecording(state);return state
}
function createDistrictGame(index:number,config:BrigadeConfig):GameState {
 const match=createLegacyMatchConfig(brigadeMapId(index,config.count),'blue',(config.seed+index*104729)>>>0)
 if(config.terrainRules)match.terrainRules=config.terrainRules
 if(config.logisticsRules)match.logisticsRules=config.logisticsRules
 if(config.artilleryMobility)match.artilleryMobility=config.artilleryMobility
 const game=initGameState('blue',{match})
 const spawn=worldSpawns[canonicalIndex(index,config.count)]
 for(const side of ['blue','red'] as const){
  if(config.startingSectorTroops)reinforceBase(game,side,config.startingSectorTroops-100)
  basesOf(game,side).forEach((base,i)=>{base.x=spawn[side].bases[i].col;base.y=spawn[side].bases[i].row})
  const gun=artOf(game,side);gun.x=spawn[side].artillery.col;gun.y=spawn[side].artillery.row
 }
 return game
}
export function notice(s:BrigadeState,side:Side,sector:number,text:string):void {
  s.notices.push({id:++s.sequence,side,sector,text,time:s.time});s.notices=s.notices.slice(-45)
}
export function reinforceBase(g:GameState,side:Side,amount:number):void {
  const bases=basesOf(g,side),whole=Math.floor(amount/bases.length),extra=amount%bases.length
  bases.forEach((base,i)=>base.troops+=whole+(i<extra?1:0))
}
export function borderEntry(g:GameState,side:Side,col:number):GridCell|null {
  const candidates=[side==='blue'?16:3,side==='blue'?17:2,side==='blue'?15:4,side==='blue'?18:1]
  for(const row of candidates){
    if(!getMapCell(g.match.mapId,col,row).layers.passable)continue
    if(g.outposts.some(o=>o.side!==side&&!concealedSmallGroup(g,o)&&Math.abs(o.x-col)+Math.abs(o.y-row)<=1))continue
    if([...g.blueBases,...g.redBases].some(b=>b.x===col&&b.y===row))continue
    return {col,row}
  }
  return null
}
function convoy(s:BrigadeState,side:Side,from:number,to:number,amount:number,kind:Convoy['kind'],entry?:GridCell,final?:number):void {
  const c:Convoy={id:++s.sequence,side,from,to,amount,kind,entry,final,elapsed:0,duration:1}
  prepareConvoy(s,c,brigadeRoadOptions(s));s.convoys.push(c)
}
export function readyAmount(s:BrigadeState,sector:number,side:Side):number {
  observeLogistics(s);return (s.transfers??[]).filter(t=>t.side===side&&t.sector===sector).reduce((n,t)=>n+taskReadyAmount(s,t),0)
}
export function applyBrigadeCommand(s:BrigadeState,seat:BrigadeSeat,c:BrigadeCommand):string|null {
  ensureBrigadeRecording(s)
  const error=executeBrigadeCommand(s,seat,c)
  if(!error)recordBrigadeCommand(s,seat,c)
  return error
}
function executeBrigadeCommand(s:BrigadeState,seat:BrigadeSeat,c:BrigadeCommand):string|null {
  if(s.winner)return 'Бой завершён'
  observeLogistics(s)
  if(c.type==='brigade-fire')return applyBrigadeArtilleryCommand(s,seat,c)
  const side=seat.side,commander=seat.sector===-1,n=s.config.count
  const validSector=(i:number)=>Number.isInteger(i)&&i>=0&&i<n
  const percent='percent'in c?(c.percent??100):100
  if(!Number.isFinite(percent)||percent<1||percent>100)return 'Неверная доля войск'
  if(c.type==='cancel-transfer'||c.type==='reroute-transfer'||c.type==='cancel-convoy'||c.type==='reroute-convoy'){
    if(!commander)return 'Команда доступна комбригу'
    if(c.type==='cancel-transfer')return cancelTransfer(s,side,c.taskId)
    if(c.type==='reroute-transfer')return ['withdraw','transfer'].includes(c.kind)?rerouteTransfer(s,side,c.taskId,c.kind,c.to,brigadeRoadOptions(s),{percent:c.percent,amount:c.amount,requestId:c.requestId}):'Неверный маршрут'
    if(c.type==='cancel-convoy')return cancelConvoy(s,side,c.convoyId,brigadeRoadOptions(s))
    return ['rear','reinforce'].includes(c.kind)?rerouteConvoy(s,side,c.convoyId,c.kind,c.to,brigadeRoadOptions(s),{percent:c.percent,amount:c.amount,requestId:c.requestId}):'Неверный маршрут'
  }
  if(c.type==='reinforce'||c.type==='rear'){
    if(!commander)return 'Команда доступна комбригу'
    if(!validSector(c.from)||!validSector(c.to)||!Number.isInteger(c.amount)||c.amount<1)return 'Выберите район и численность'
    if(s.reserve[side][c.from]<c.amount)return 'Недостаточно резерва'
    if(c.type==='rear'&&c.from===c.to)return 'Выберите другой участок рокадной дороги'
    s.reserve[side][c.from]-=c.amount;convoy(s,side,c.from,c.to,c.amount,c.type)
    notice(s,side,-1,`${c.amount} ед. направлено ${c.type==='rear'?'по рокаде к':'на базу'} РО-${sectorNumber(c.to,s.config.count)}`);return null
  }
  if(!('sector' in c)||!validSector(c.sector))return 'Неверный район'
  const sec=s.sectors[c.sector],g=sec.game
  if(c.type==='signal'){
    if(commander||seat.sector!==c.sector||!['normal','danger','critical'].includes(c.level))return 'Состояние района сообщает его комбат'
    sec.signals??={};sec.signals[side]=c.level;return null
  }
  if(c.type==='deploy'||c.type==='fire'||c.type==='artillery'){
    if(commander||seat.sector!==c.sector)return 'Комбриг ставит задачи; отрядами управляет комбат'
    if(!validCell(c.to))return 'Цель вне карты'
    if(c.type==='deploy')return validCell(c.from)&&deployTroops(g,c.from.col,c.from.row,c.to.col,c.to.row,side,percent)?null:'Перемещение сейчас невозможно'
    if(c.type==='fire')return fireArtillery(g,side,c.to.col,c.to.row)?null:'Артиллерия не готова'
    return moveArtillery(g,side,c.to.col,c.to.row)?null:'Перемещение артиллерии невозможно'
  }
  if(!commander)return 'Команда доступна комбригу'
  if(c.type==='clear'){if(!c.kind||c.kind==='defend'){if(sec.operationProgress)delete sec.operationProgress[side]}if(c.kind)delete sec.orders[side][c.kind];else{sec.orders[side]={};for(const t of s.transfers??[])if(t.side===side&&t.sector===c.sector)cancelTransfer(s,side,t.id)}return null}
  if(c.type==='order'){
    if(!['defend','reserve','attack','retreat'].includes(c.kind)||!validCell(c.from)||!validCell(c.to))return 'Неверный приказ'
    if(c.kind==='reserve'&&(!Number.isInteger(c.amount)||c.amount!<1||c.amount!>99))return 'Укажите от 01 до 99 юнитов'
    if(c.kind==='reserve'&&(!getMapCell(g.match.mapId,c.to.col,c.to.row).layers.passable||[...g.blueBases,...g.redBases].some(b=>b.x===c.to.col&&b.y===c.to.row)))return 'Выберите доступную клетку сбора вне базы'
    if(c.path&&(!Array.isArray(c.path)||c.path.length>80||c.path.some(p=>!validCell(p))))return 'Неверная линия приказа'
    if(c.radius!==undefined&&(!Number.isFinite(c.radius)||c.radius<1||c.radius>5))return 'Неверный сектор сбора'
    if(c.kind==='attack'&&sec.orders[side].defend&&!insideDefense(sec.orders[side].defend,c.to,side))return 'Цель за красным рубежом. Сначала измените или снимите рубеж.'
    sec.orders[side][c.kind]={kind:c.kind,from:c.from,to:c.to,percent,at:s.time,amount:c.amount,path:c.path,shape:c.shape,radius:c.radius}
    if(c.kind==='defend'&&sec.operationProgress)delete sec.operationProgress[side]
    if(c.kind==='attack')delete sec.orders[side].retreat
    if(c.kind==='retreat')delete sec.orders[side].attack
    notice(s,side,c.sector,`Приказ комбрига: ${{defend:'обороняться за красным рубежом, не выходить за него; сохранять укрытые позиции',reserve:`собрать ${c.amount} ед. резерва`,attack:c.shape==='area'?'овладеть указанным квадратом; вести бой за цель':'прорыв к цели: обходить промежуточные бои, оставляя прикрытие',retreat:'отойти по направлению'}[c.kind]}`);return null
  }
  if(c.type==='withdraw'||c.type==='transfer')return requestTransfer(s,side,c.sector,c.sourceId??'',c.type,c.to,percent,c.amount)
  if(c.type==='cross')return null
  return 'Неизвестная команда'
}
export function reserveProgress(sec:Sector,side:Side):{requested:number;actual:number} {
  const order=sec.orders[side].reserve
  if(!order)return {requested:0,actual:0}
  const actual=sec.game.outposts.filter(p=>p.side===side&&inReserveArea(p,order)).reduce((n,p)=>n+p.troops,0)
  return {requested:order.amount??Math.floor(armyStrength(sec.game,side).total*order.percent/100),actual:Math.floor(actual)}
}
export function inReserveArea(p:{x:number;y:number},order:BrigadeOrder):boolean{return Math.hypot(p.x-order.to.col,p.y-order.to.row)<=(order.radius??1.4)}
/** Only physical troops in a commander-designated assembly area belong on the front. */
export function collectedReserves(sec:Sector,side:Side):Outpost[] {
 const order=sec.orders[side].reserve
 return order?sec.game.outposts.filter(o=>o.side===side&&o.troops>=1&&inReserveArea(o,order)):[]
}
export function tickBrigade(s:BrigadeState,dt:number,humanBattalions:Set<string>=new Set(),aiCommanders:Side[]=['red']):void {
  if(s.winner)return
  beforeBrigadeStep(s)
  const wallStep=Math.min(.1,Math.max(0,dt)),step=wallStep*brigadeGameSpeed(s.config);s.time+=step;s.tick++;observeLogistics(s)
  for(const side of aiCommanders){tickCommander(s,side);if(s.brigadeArtillery)tickBrigadeArtilleryAI(s,side)}
  s.sectors.forEach((sec,i)=>{
    for(const side of ['blue','red'] as const)if(!humanBattalions.has(`${side}:${i}`)){
      recordBattalionActions(s,i,side,tickBattalion(s,i,side));sec.signals??={};sec.signals[side]=assessSectorSignal(sec,side)
    }
    updateGameState(sec.game,step,{baseRegeneration:false,...(s.config.speedRules===2?{projectileDt:wallStep}:{})})
  })
  tickLogistics(s,step,brigadeRoadOptions(s))
  const lostBlue:number[]=[],lostRed:number[]=[]
  s.sectors.forEach((sec,i)=>{if(sec.game.blueArt.hp<=0)lostBlue.push(i);if(sec.game.redArt.hp<=0)lostRed.push(i)})
  if(lostBlue.length||lostRed.length){s.winner=lostBlue.length&&lostRed.length?'draw':lostBlue.length?'red':'blue';s.lostSectors=[...new Set([...lostBlue,...lostRed])];s.sectors.forEach(sec=>sec.game.phase='ended')}
  // Sector simulators cannot decide this: reserves and convoys belong to the whole brigade.
  if(!s.winner && s.sectors.every(sec=>!hasGroundForces(sec.game))
    && [...s.reserve.blue,...s.reserve.red].every(n=>n===0) && s.convoys.every(c=>c.amount<=0)
    && (s.transfers??[]).every(t=>t.amount<=0)){
    s.winner='draw';s.endReason='exhausted';s.sectors.forEach(sec=>{sec.game.phase='ended';sec.game.winner='draw';sec.game.endReason='exhausted'})
  }
  recordBrigadeStep(s)
}
export function threat(sec:Sector,side:Side):boolean {
  const art=artOf(sec.game,side)
  return art.hp<6||art.suppressed||sec.game.columns.some(c=>c.side!==side&&Math.abs(c.x-art.x)+Math.abs(c.y-art.y)<5&&knownForce(sec.game,side,c))
}

/** AI reports the same three states a human battalion may send explicitly. */
export function assessSectorSignal(sec:Sector,side:Side):SectorSignal {
  const g=sec.game,art=artOf(g,side),front=side==='blue'?12:7
  const attackers=[...g.outposts,...g.columns].filter(p=>p.side!==side&&p.troops>0&&knownForce(g,side,p))
  const nearArt=attackers.some(p=>Math.abs(p.x-art.x)+Math.abs(p.y-art.y)<4)
  if(art.hp<5||nearArt)return 'critical'
  if(art.suppressed||attackers.some(p=>side==='blue'?p.y>=front:p.y<=front))return 'danger'
  return 'normal'
}
