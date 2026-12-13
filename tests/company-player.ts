import { createMatchConfig } from '../src/core/match'
import { createCampaignMechanic } from '../src/game/campaign/mechanic'
import { COMPANY_OPERATIONS, type CompanyMissionId } from '../src/game/campaign/company'
import { MISSIONS } from '../src/game/campaign/catalog'
import { createScenario, updateScenario, recordScenarioCommand, scenarioStatus, groundPoint, validScenarioSnapshot, type Point } from '../src/game/campaign/scenarios'
import { companyStatus } from '../src/game/campaign/companyLogic'
import { deployTroops, fireArtillery, moveArtillery, isGroundPositionInContact } from '../src/core/mechanics/mechanic1/update'
import { knownForce } from '../src/core/mechanics/mechanic1/terrain-experiment'
import { createGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import type { Base, Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { getMapCell } from '../src/core/maps/terrain'
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
type Source=Base|Outpost

/** A repeatable player using real orders and observed enemies. No state edits. */
export function playCompany(id:CompanyMissionId,seed=60,seconds=1100,resumeEachStage=false){
 const mech=createCampaignMechanic(id),s=mech.init('blue',{match:createMatchConfig(MISSIONS[id].mapId,'blue',seed)}),op=COMPANY_OPERATIONS[id]
 let r=createScenario(s,id,seed)
 const log:unknown[]=[];let nextOrder=0,lastStage=-1;const history:unknown[]=[]
 const own=()=>s.outposts.filter(o=>o.side==='blue'&&o.ready&&o.troops>=1)
 const incoming=(p:Point)=>s.columns.filter(c=>c.side==='blue'&&dist({x:c.tx,y:c.ty},p)<.6).reduce((n,c)=>n+c.troops,0)
 function send(from:Source,to:Point,pct=100){
  const target=groundPoint(id,to,from);if(dist(from,target)<.5)return false
  if(isGroundPositionInContact(s,from))pct=Math.min(75,pct)
  const result=deployTroops(s,from.x,from.y,target.x,target.y,'blue',pct)
  if(!result)return false
  recordScenarioCommand(s,r,{type:'deploy',payload:{fromX:from.x,fromY:from.y,toX:target.x,toY:target.y,percentage:pct}})
  log.push([Math.round(s.gameTime*10)/10,r.stage,'move',from.x,from.y,target.x,target.y,pct]);return true
 }
 function fire(p:Point){if(!fireArtillery(s,'blue',Math.round(p.x),Math.round(p.y)))return false;recordScenarioCommand(s,r,{type:'artillery',payload:{toX:Math.round(p.x),toY:Math.round(p.y)}});log.push([Math.floor(s.gameTime),r.stage,'fire',p.x,p.y]);return true}
 function donors(p:Point,min=1,keep=true){
  const g=op.stages[r.stage]
  return [...s.blueBases,...own()].filter(o=>o.troops>=min&&!o.withdrawalLocked&&dist(o,p)>.6)
   .filter(o=>!keep||!(g.control??[]).some(k=>dist(o,op.areas[k])<=1.45&&o.troops+own().filter(x=>x.id!==o.id&&dist(x,op.areas[k])<=1.45).reduce((n,x)=>n+x.troops,0)<(g.min??6)+4))
   .sort((a,b)=>Number('lastRegen'in b)-Number('lastRegen'in a)||b.troops-a.troops)
 }
 function ensure(p:Point,n:number,keep=true){
  const present=own().filter(o=>dist(o,p)<1.4).reduce((t,o)=>t+o.troops,0)+incoming(p)
  if(present>=n)return false
  for(const from of donors(p,3,keep)){
   const need=n-present,g=op.stages[r.stage]
   let pct=([25,50,75,100].find(v=>Math.floor(from.troops*v/100)>=need)??100)
   if(keep)for(const k of g.control??[])if(dist(from,op.areas[k])<=1.45){const others=own().filter(o=>o.id!==from.id&&dist(o,op.areas[k])<=1.45).reduce((t,o)=>t+o.troops,0);const reserve=Math.max(0,(g.min??6)-others);pct=[100,75,50,25].find(v=>from.troops-Math.floor(from.troops*v/100)>=reserve)??0}
   if(!pct)continue
   if(send(from,p,pct))return true
  }
  return false
 }
 function scout(p:Point){
  const candidates=[p,...[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]].map(([dx,dy])=>({x:p.x+dx,y:p.y+dy}))].filter(q=>q.x>=0&&q.x<=9&&q.y>=0&&q.y<=19&&getMapCell(s.match.mapId,q.x,q.y).layers.passable&&!own().some(o=>o.troops>7&&dist(o,q)<.5))
  const target=candidates.sort((a,b)=>Number(getMapCell(s.match.mapId,b.x,b.y).layers.concealment!=='none')-Number(getMapCell(s.match.mapId,a.x,a.y).layers.concealment!=='none'))[0]??p
  if(own().some(o=>dist(o,p)<=1.4&&o.troops<=7)||incoming(p)>0)return false
  const small=own().filter(o=>o.troops<=7&&!o.withdrawalLocked).sort((a,b)=>dist(a,p)-dist(b,p))[0]
  if(small&&send(small,target))return true
  for(const from of donors(p,4,false)){
   const pct=[25,50,75,100].find(v=>Math.floor(from.troops*v/100)>=2&&Math.floor(from.troops*v/100)<=7)
   if(pct&&send(from,target,pct))return true
  }
  const from=donors(p,8,false)[0]
  if(from)return send(from,{x:Math.max(0,from.x-1),y:Math.min(18,from.y+1)},25)
  return false
 }
 function order(){
  const g=op.stages[r.stage],st=scenarioStatus(s,r),cs=companyStatus(s,r),c=r.company!
  const visible=[...s.outposts,...s.columns].filter(e=>e.side==='red'&&e.troops>=1&&knownForce(s,'blue',e))
  if(g.disengage&&c.withdrawals===0){
   const tied=own().filter(o=>!o.withdrawalLocked&&isGroundPositionInContact(s,o)&&o.troops>=8).sort((a,b)=>b.troops-a.troops)[0]
   if(tied&&send(tied,op.areas.flank,75))return
   if(ensure(op.areas.front,54,false))return
  }
  if(g.searchPatrol&&!c.patrolFound){if(scout(op.areas.patrol))return}
  if(g.clearPatrol&&cs.patrolAlive){
   const target=visible.find(o=>dist(o,op.areas.patrol)<1)
   if(target&&fire(target))return
   const group=own().sort((a,b)=>dist(a,op.areas.patrol)-dist(b,op.areas.patrol))[0]
   if(group&&send(group,op.areas.patrol))return
  }
  if(g.smallRecon){for(const key of g.smallRecon)if(!c.smallAreas.includes(key)&&scout(op.areas[key]))return}
  if(g.observedShot&&c.observedShots===0){
   if(visible[0]&&fire(visible[0]))return
   // Observe the crossroads from two cells away: adjacent camouflage now fires.
   if(scout(id==='c01'?{x:5,y:10}:op.areas.front))return
  }
  if(g.mass&&(cs.mass<g.mass||c.merges<(g.merges??0))){
   const largest=own().filter(o=>o.troops>7&&!o.withdrawalLocked).sort((a,b)=>b.troops-a.troops)[0]
   const p=largest??op.areas.rear
   for(const from of donors(p,5,false))if(incoming(p)+cs.mass<g.mass+10&&send(from,p))return
  }
  if(s.redArt.hp>0&&s.redArt.visible&&g.battery&&!g.capture&&fire(s.redArt))return
  if(!g.disengage){const target=visible.filter(o=>!g.searchPatrol||o.troops>7).sort((a,b)=>b.y-a.y||b.troops-a.troops)[0];if(target&&fire(target))return}
  for(const key of g.recon??[])if(!r.observed.includes(key)&&scout(op.areas[key]))return
  if(g.relocate&&!st.artReady&&!s.blueArt.moving&&moveArtillery(s,'blue',op.areas.art.x,op.areas.art.y)){
   recordScenarioCommand(s,r,{type:'art_move',payload:{toX:op.areas.art.x,toY:op.areas.art.y}});log.push([Math.floor(s.gameTime),r.stage,'gun-move']);return
  }
  const needed=g.count??g.control?.length??0
  if(st.controlled.length<needed){for(const k of (g.control??[]).filter(k=>!st.controlled.includes(k))){if(ensure(op.areas[k],Math.max(24,(g.min??6)+10)))return}}
  if(g.capture&&s.redArt.hp>0||g.battery&&s.redArt.hp>0&&!s.redArt.visible){
   const p=s.redArt.visible?{x:Math.round(s.redArt.x),y:Math.round(s.redArt.y)}:op.areas.battery
   if(g.battery&&!g.capture){if(scout(p))return}else if(ensure(p,35))return
  }
  if(g.returnTroops&&cs.returned<g.returnTroops){if(ensure(op.areas.rear,g.returnTroops+3))return}
  if(g.rear&&st.rear<g.rear){if(ensure(op.areas.rear,g.rear+4))return}
  // Support only observed threats. Do not chase the first mission's search force.
  if(id!=='c01'&&!g.ignoreWaves){
   for(const enemy of visible){
    const close=own().filter(o=>dist(o,enemy)<3).sort((a,b)=>dist(a,enemy)-dist(b,enemy))[0]
    if(close&&close.troops<enemy.troops*1.2&&ensure(close,enemy.troops*1.5+10))return
   }
  }
 }
 for(let i=0;s.gameTime<seconds&&!['complete','failed'].includes(r.phase);i++){
  if(s.gameTime>=nextOrder){order();nextOrder=s.gameTime+2.5}
  mech.update(s,.05);updateScenario(s,r)
  if(lastStage!==r.stage){
   lastStage=r.stage;history.push([r.stage,Math.round(s.gameTime),Math.round(scenarioStatus(s,r).force)])
   if(resumeEachStage){const snapshot=createGameSnapshot(s),runtime=structuredClone(r);if(!mech.hydrateSnapshot(s,snapshot,'blue'))throw Error('Restore failed');r=createScenario(s,id,seed,runtime)}
  }
  if(i%200===0&&!validScenarioSnapshot(r,id,seed,createGameSnapshot(s)))throw Error('Invalid save '+id+' '+s.gameTime+' '+JSON.stringify(r.company))
 }
 return {id,seed,phase:r.phase,stage:r.stage,time:Math.round(s.gameTime),reason:r.failure,history,company:r.company,st:scenarioStatus(s,r),cs:companyStatus(s,r),own:own().map(o=>[o.x,o.y,Math.round(o.troops),o.withdrawalLocked]),enemy:[...s.outposts,...s.columns].filter(o=>o.side==='red'&&knownForce(s,'blue',o)).map(o=>[o.x,o.y,Math.round(o.troops)]),gun:[s.redArt.hp,s.redArt.neutralizedBy],events:r.events.slice(-5),log:log.slice(-12),completedStages:r.completedStages}
}
