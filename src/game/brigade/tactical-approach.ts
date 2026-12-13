import type {EnemyTuning} from '../../core/enemy-ai'
import type {GridCell,Side} from '../../core/types'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import {experimental,fieldPath,fieldCanObserveCell,knownForce,fieldTraversal} from '../../core/mechanics/mechanic1/terrain-experiment'
import {findPath} from '../../core/maps/pathfinding'
import {getTraversalInfo} from '../../core/maps/terrain'

export interface TacticalApproach {blocked:ReadonlySet<string>;path:GridCell[];score:number}
/** Compare legal approaches to an explicit destination; never change its contingent or consult hidden forces. */
export function tacticalApproach(g:GameState,side:Side,source:{x:number;y:number},target:GridCell,count:number,tuning:EnemyTuning,boundary?:ReadonlySet<string>,preferred?:ReadonlySet<string>):TacticalApproach|null{
 const start={col:Math.round(source.x),row:Math.round(source.y)},key=(p:GridCell)=>`${p.col},${p.row}`
 const enemies=[...g.blueBases,...g.redBases,...g.outposts,...g.columns].filter(e=>e.side!==side&&e.troops>0&&knownForce(g,side,e))
 const own=[...g.blueBases,...g.redBases,...g.outposts,...g.columns].filter(e=>e.side===side&&e.troops>0&&!(e.x===source.x&&e.y===source.y))
 const support=(p:GridCell)=>own.filter(o=>Math.hypot(o.x-p.col,o.y-p.row)<=2).reduce((n,o)=>n+o.troops,0)
 const seen=new Map<string,boolean>(),visible=(p:GridCell)=>{const k=key(p);if(!seen.has(k))seen.set(k,fieldCanObserveCell(g,side,p.col,p.row));return seen.get(k)!}
 const route=(blocked:ReadonlySet<string>)=>experimental(g)?fieldPath(g.match.mapId,start,target,count,blocked):findPath(g.match.mapId,start,target,blocked)
 const direct=route(boundary??new Set());if(!direct)return null
 const variants=[new Set(boundary)]
 for(let i=1;i<Math.max(1,Math.min(4,tuning.tacticalDepth));i++){
  const blocked=new Set([...(boundary??[]),...(i===1&&preferred?preferred:[])]),radius=i-1
  for(const enemy of enemies)for(let row=Math.max(0,Math.round(enemy.y)-radius);row<=Math.min(19,Math.round(enemy.y)+radius);row++)for(let col=Math.max(0,Math.round(enemy.x)-radius);col<=Math.min(9,Math.round(enemy.x)+radius);col++){
   if(Math.max(Math.abs(col-start.col),Math.abs(row-start.row))>1&&Math.max(Math.abs(col-target.col),Math.abs(row-target.row))>1)blocked.add(`${col},${row}`)
  }
  // Also compare an alternate approach when the direct middle is poorly observed or unsupported.
  if(i>=2){const middle=direct.slice(2,-2).sort((a,b)=>((visible(a)?0:tuning.recon)-support(a)*tuning.coordination/100)-((visible(b)?0:tuning.recon)-support(b)*tuning.coordination/100)).at(-1);if(middle)blocked.add(key(middle))}
  variants.push(blocked)
 }
 const options:TacticalApproach[]=[]
 for(const blocked of variants){
  const path=blocked===variants[0]?direct:route(blocked);if(!path)continue
  let travel=0,risk=0,deficit=0,unknown=0,covered=0
  for(let i=1;i<path.length;i++){
   const p=path[i],prior=path[i-1],traversal=experimental(g)?fieldTraversal(g.match.mapId,prior,p,count):getTraversalInfo(g.match.mapId,prior,p)
   travel+=Math.hypot(p.col-prior.col,p.row-prior.row)/Math.max(.1,traversal.speedMultiplier)
   const pressure=enemies.filter(e=>Math.hypot(e.x-p.col,e.y-p.row)<=2).reduce((n,e)=>n+e.troops,0),friends=support(p)
   risk+=pressure/Math.max(1,count);deficit+=Math.max(0,pressure*tuning.concentration/100-count-friends)/Math.max(1,count)
   unknown+=Number(!visible(p));covered+=Math.min(count,friends)/Math.max(1,count)
  }
  const score=travel*(.5+tuning.aggression/100)+risk*(.25+tuning.flank/40+tuning.caution/100)+deficit*4+unknown*tuning.recon/100-covered*tuning.coordination/100
  options.push({blocked,path,score})
 }
 return options.sort((a,b)=>a.score-b.score)[0]??null
}
