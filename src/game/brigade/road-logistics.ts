import { concealedSmallGroup } from '../../core/mechanics/mechanic1/terrain-experiment'
import type { Side, GridCell } from '../../core/types'
import { getMapCell } from '../../core/maps/terrain'
import { findPath } from '../../core/maps/pathfinding'
import {entryDefense,type LogisticsState, type LogisticsOptions} from './logistics'
import {brigadeGameSpeed,brigadeReserveSpeed,type BrigadeSpeedConfig} from './speed'
import { rearAnchor, districtAccess, tacticalToWorld, worldToTactical, pairedGates, routeAlongRoads, routeLength, WORLD_DEPTH, WORLD_LENGTH } from './world'

function available(s:LogisticsState,index:number,side:Side,p:GridCell,entry=false):boolean{
 const g=s.sectors[index].game
 return getMapCell(g.match.mapId,p.col,p.row).layers.passable
  &&![...g.blueBases,...g.redBases].some(b=>b.x===p.col&&b.y===p.row)
  &&(entry&&s.config.logisticsRules===1?entryDefense(g,side,p)<=7:![...g.outposts,...g.columns.filter(c=>!c.arrived)].some(p2=>p2.side!==side&&p2.troops>0&&!concealedSmallGroup(g,p2)&&Math.abs(p2.x-p.col)+Math.abs(p2.y-p.row)<=1))
}

/** The same atlas graph drives all off-field movement. No endpoint interpolation. */
export function brigadeRoadOptions(s:LogisticsState & {config:BrigadeSpeedConfig}):LogisticsOptions{
 const count=s.config.count,layout=(s.config as {worldLayout?:2}).worldLayout??1
 // Durations use the shared tactical clock. Persist the relative reserve pace
 // in every route so restored convoys, AI arrival estimates and replay agree.
 const durationScale=brigadeGameSpeed(s.config)/brigadeReserveSpeed(s.config)
 return {
  routeScale:{x:WORLD_DEPTH,y:WORLD_LENGTH},
  rearPoint:(index,side)=>rearAnchor(index,count,side,layout),
  fieldPoint:(index,p)=>tacticalToWorld(index,p.col,p.row,count),
  basePoint:(index,side)=>districtAccess(index,side,count),
  route:(from,to)=>routeAlongRoads(from,to,count,layout),
  duration:route=>Math.max(2,routeLength(route)/1.2)*durationScale,
  pairedGate:(_state,from,to,side)=>{
   const gates=pairedGates(Math.max(from,to),count)
   if(side==='red')gates.reverse()
   for(const gate of gates){
    const exit=to>from?gate.from:gate.to,entry=to>from?gate.to:gate.from
    if(available(s,from,side,exit)&&available(s,to,side,entry,true))return {exit,entry}
   }
   return null
  },
  rearGate:(_state,index,side)=>{
   const g=s.sectors[index].game,access=worldToTactical(index,districtAccess(index,side,count),count)
   const own=side==='blue'?g.blueBases:g.redBases,candidates:GridCell[]=[]
   for(let row=0;row<20;row++)for(let col=0;col<10;col++){
    const p={col,row};if(available(s,index,side,p)&&getMapCell(g.match.mapId,col,row).layers.road==='road')candidates.push(p)
   }
   candidates.sort((a,b)=>(Math.abs(a.col-access.col)+Math.abs(a.row-access.row))-(Math.abs(b.col-access.col)+Math.abs(b.row-access.row)))
   return candidates.find(p=>findPath(g.match.mapId,{col:own[0].x,row:own[0].y},p))??null
  },
 }
}
