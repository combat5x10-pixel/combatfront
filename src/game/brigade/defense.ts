import type { Side, GridCell } from '../../core/types'
import type { BrigadeOrder, Sector } from './model'
import { getMapCell, getDirectDamageTakenMultiplier } from '../../core/maps/terrain'

/** A red stroke is the forward limit of the permitted area, never a destination list. */
export function defenseLimit(order:BrigadeOrder|undefined,col:number,side:Side):number {
 if(!order)return side==='blue'?10:9
 const path=order.path?.length?order.path:[order.from,order.to],hits:number[]=[]
 for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i]
  if(col<Math.min(a.col,b.col)||col>Math.max(a.col,b.col))continue
  if(a.col===b.col)hits.push(a.row,b.row)
  else hits.push(a.row+(b.row-a.row)*(col-a.col)/(b.col-a.col))
 }
 if(!hits.length){const p=[...path].sort((a,b)=>Math.abs(a.col-col)-Math.abs(b.col-col))[0];hits.push(p.row)}
 return side==='blue'?Math.max(...hits):Math.min(...hits)
}
export function insideDefense(order:BrigadeOrder|undefined,p:GridCell,side:Side):boolean {
 const limit=defenseLimit(order,p.col,side)
 return side==='blue'?p.row>=limit:p.row<=limit
}
export function defenseBlocked(order:BrigadeOrder|undefined,side:Side):Set<string>{
 const blocked=new Set<string>()
 for(let row=0;row<20;row++)for(let col=0;col<10;col++)if(!insideDefense(order,{col,row},side))blocked.add(`${col},${row}`)
 return blocked
}
/** Select covered, separated positions behind the limit; retain useful existing positions. */
export function defensiveCells(sec:Sector,side:Side):GridCell[]{
 const g=sec.game,order=sec.orders[side].defend,bases=side==='blue'?g.blueBases:g.redBases
 const candidates:Array<GridCell & {baseScore:number}>=[]
 const occupied=new Set(g.outposts.filter(o=>o.side===side&&o.ready&&o.troops>=4).map(o=>`${o.x},${o.y}`))
 const baseCells=new Set([...g.blueBases,...g.redBases].map(b=>`${b.x},${b.y}`))
 const advice=side==='blue'?sec.friendlyAdvice:sec.enemyAdvice
 const focus=advice&&advice.until>g.time&&['hold','support'].includes(advice.plan.posture)?advice.plan.axis:null
 for(let row=0;row<20;row++)for(let col=0;col<10;col++){
  const depth=side==='blue'?19-row:row,p={col,row}
  if(depth<(order?0:4)||depth>9||!insideDefense(order,p,side)||!getMapCell(g.match.mapId,col,row).layers.passable)continue
  if(baseCells.has(`${col},${row}`))continue
  candidates.push({...p,baseScore:getDirectDamageTakenMultiplier(g.match.mapId,col,row)*5
   +Math.abs(depth-6)*.5+(focus===null?0:Math.abs(col-focus)*.12)
   +Math.min(...bases.map(b=>Math.abs(b.x-col)+Math.abs(b.y-row)))*.12
   -(occupied.has(`${col},${row}`)?2.5:0)})
 }
 const chosen:GridCell[]=[]
 for(const lane of [0,9,3,6,4]){
  let best:GridCell|undefined,bestScore=Infinity
  for(const p of candidates){
   if(chosen.some(q=>Math.abs(p.col-q.col)+Math.abs(p.row-q.row)<2))continue
   const score=p.baseScore+Math.abs(p.col-lane)*1.6
   if(score<bestScore){best=p;bestScore=score}
  }
  if(best)chosen.push({col:best.col,row:best.row})
 }
 return chosen
}
