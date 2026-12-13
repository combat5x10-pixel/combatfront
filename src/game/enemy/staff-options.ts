import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {Side} from '../../core/types'
import type {EnemyAdvice,EnemyTuning} from '../../core/enemy-ai'
import {canSideObserveCell} from '../../core/mechanics/mechanic1/update'
import {getMapCell,getDirectDamageTakenMultiplier,getTraversalInfo} from '../../core/maps/terrain'
import {experimental,reportedTroops,fieldTraversal} from '../../core/mechanics/mechanic1/terrain-experiment'

/** One multi-source search replaces dozens of separate A* searches per district. */
export function staffTravelCosts(g:GameState,sources:Array<{x:number;y:number}>):Float64Array{
 const costs=new Float64Array(200).fill(Infinity),closed=new Uint8Array(200)
 for(const p of sources)costs[Math.round(p.y)*10+Math.round(p.x)]=0
 for(let n=0;n<200;n++){
  let current=-1,best=Infinity
  for(let i=0;i<200;i++)if(!closed[i]&&costs[i]<best){best=costs[i];current=i}
  if(current<0)break
  closed[current]=1;const col=current%10,row=Math.floor(current/10)
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
   if(!dx&&!dy||experimental(g)&&dx&&dy)continue
   const x=col+dx,y=row+dy;if(x<0||x>9||y<0||y>19)continue
   const index=y*10+x;if(closed[index])continue
   const edge=experimental(g)?fieldTraversal(g.match.mapId,{col,row},{col:x,row:y}):getTraversalInfo(g.match.mapId,{col,row},{col:x,row:y});if(!edge.passable)continue
   costs[index]=Math.min(costs[index],best+(dx&&dy?Math.SQRT2:1)/Math.max(.1,edge.speedMultiplier))
  }
 }
 return costs
}

/** Shared, bounded option builder. Hidden enemy state is never a scoring input. */
export function staffOptions(g:GameState,district:number,tuning:EnemyTuning,side:Side='red'){
 const enemy=side==='red'?'blue':'red',gun=side==='red'?g.redArt:g.blueArt,bases=side==='red'?g.redBases:g.blueBases
 const own=[...bases,...g.outposts.filter(p=>p.side===side&&p.ready)].filter(p=>p.troops>0)
 const visible=experimental(g)?reportedTroops(g,side):[...(enemy==='red'?g.redBases:g.blueBases),...g.outposts.filter(p=>p.side===enemy),...g.columns.filter(p=>p.side===enemy&&!p.arrived)]
  .filter(p=>p.troops>0&&canSideObserveCell(g,side,Math.round(p.x),Math.round(p.y)))
 const depth=(y:number)=>side==='red'?y:19-y,row=depth
 const threats=visible.filter(p=>depth(p.y)<=7)
 const frontline=Math.max(4,...own.filter(p=>p.troops>=6).map(p=>depth(p.y)))
 const intents:Array<{axis:number;depth:number;posture:EnemyAdvice['posture']}>=[]
 for(const axis of [0,2,4,5,7,9]){
  intents.push({axis,depth:Math.min(17,Math.round(frontline)+3),posture:'attack'})
  intents.push({axis,depth:Math.min(12,Math.round(frontline)+2),posture:'probe'})
 }
 for(const p of threats)intents.push({axis:Math.round(p.x),depth:Math.max(4,Math.min(7,Math.round(depth(p.y))-1)),posture:'support'})
 for(const axis of [1,4,8])intents.push({axis,depth:5,posture:'hold'})
 const ownTotal=own.reduce((n,p)=>n+p.troops,0),danger=threats.reduce((n,p)=>n+p.troops/(1+Math.hypot(p.x-gun.x,p.y-gun.y)),0)
 const sources=[...own].sort((a,b)=>b.troops-a.troops).slice(0,4)
 const travelCosts=staffTravelCosts(g,sources)
 const options=intents.flatMap(intent=>{
  const x=intent.axis,y=row(intent.depth),cell=getMapCell(g.match.mapId,x,y)
  if(!cell.layers.passable||[...g.blueBases,...g.redBases].some(b=>b.x===x&&b.y===y))return []
  const travel=travelCosts[y*10+x]
  if(!Number.isFinite(travel))return []
  const opposition=visible.reduce((n,e)=>n+(Math.hypot(e.x-x,e.y-y)<=3?e.troops:0),0)
  const supporting=own.reduce((n,p)=>n+(Math.hypot(p.x-x,p.y-y)<=3?p.troops:0),0)
  const cover=getDirectDamageTakenMultiplier(g.match.mapId,x,y)
  const available=ownTotal*(1-tuning.reservePercent/100),ratio=(available+supporting*.3)/Math.max(10,opposition)
  const defensive=intent.posture==='hold'||intent.posture==='support'
  const score=defensive?danger*4-(threats.length?Math.min(...threats.map(p=>Math.abs(x-p.x)+Math.abs(y-p.y)))*2:5)-travel:
   intent.depth*2+Math.min(4,ratio)*5-travel-cover*3-danger*3+(intent.posture==='probe'&&opposition===0?3:0)
  return [{...intent,district,score:Math.round(score*10)/10,travelCost:Math.round(travel*10)/10,opposition:Math.round(opposition),support:Math.round(supporting),cover}]
 }).sort((a,b)=>b.score-a.score||a.axis-b.axis)
 return {options:options.slice(0,6),danger:Math.round(danger),ownTotal:Math.round(ownTotal),visibleTotal:Math.round(visible.reduce((n,p)=>n+p.troops,0))}
}
