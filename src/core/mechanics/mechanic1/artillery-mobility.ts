import type {GridCell} from '../../types'
import type {MapId} from '../../maps/types'
import type {Artillery} from './game-types'
import {getMapCell,getFieldTraversalInfo} from '../../maps/terrain'
import {BRIGADE_ARTILLERY_FLANK_DEPTH,GRID} from './config'

/** Find a physical route in the rear row and four ranks ahead, without consulting enemy
 * positions or fog. Interior cells are transit detours around real obstacles;
 * destinations remain the rear row and the two outer flanks. */
export function brigadeGunPath(mapId:MapId,gun:Artillery,target:GridCell):GridCell[]|null {
 const rear=gun.side==='blue'?GRID.rows-1:0
 const valid=(p:GridCell)=>p.col>=0&&p.col<GRID.cols&&p.row>=0&&p.row<GRID.rows&&Math.abs(p.row-rear)<=BRIGADE_ARTILLERY_FLANK_DEPTH&&getMapCell(mapId,p.col,p.row).layers.passable
 if(!valid(target))return null
 const id=(p:GridCell)=>p.row*GRID.cols+p.col,point=(i:number)=>({col:i%GRID.cols,row:Math.floor(i/GRID.cols)})
 const costs=new Map<number,number>(),previous=new Map<number,number>(),open=new Set<number>()
 // Redirection during travel can begin at either end of the current edge.
 for(const col of new Set([Math.floor(gun.x),Math.ceil(gun.x)]))for(const row of new Set([Math.floor(gun.y),Math.ceil(gun.y)])){
  const p={col,row};if(!valid(p)||Math.abs(gun.x-col)>1e-8&&Math.abs(gun.y-row)>1e-8)continue
  if(Math.hypot(col-gun.x,row-gun.y)>1e-8){
   const other={col:col===Math.floor(gun.x)?Math.ceil(gun.x):Math.floor(gun.x),row:row===Math.floor(gun.y)?Math.ceil(gun.y):Math.floor(gun.y)}
   if(!valid(other)||getFieldTraversalInfo(mapId,other,p,20,true).speedMultiplier<=0)continue
  }
  costs.set(id(p),Math.hypot(col-gun.x,row-gun.y));open.add(id(p))
 }
 const goal=id(target)
 while(open.size){
  let current=-1,best=Infinity
  for(const k of open){const cost=costs.get(k)!;if(cost<best||cost===best&&(current<0||k<current)){current=k;best=cost}}
  open.delete(current)
  if(current===goal){
   const path:GridCell[]=[];let k=goal
   while(true){path.unshift(point(k));const parent=previous.get(k);if(parent===undefined)break;k=parent}
   if(path.length&&Math.hypot(path[0].col-gun.x,path[0].row-gun.y)<1e-8)path.shift()
   return path
  }
  const a=point(current)
  for(const [dc,dr] of [[-1,0],[1,0],[0,-1],[0,1]]){
   const b={col:a.col+dc,row:a.row+dr};if(!valid(b))continue
   const traversal=getFieldTraversalInfo(mapId,a,b,20,true)
   if(!traversal.passable||traversal.speedMultiplier<=0)continue
   const cost=best+1/traversal.speedMultiplier,k=id(b)
   if(cost>=(costs.get(k)??Infinity))continue
   costs.set(k,cost);previous.set(k,current);open.add(k)
  }
 }
 return null
}
