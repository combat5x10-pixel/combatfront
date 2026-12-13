import { createMatchConfig } from '../src/core/match'
import { createCampaignMechanic } from '../src/game/campaign/mechanic'
import { MISSIONS } from '../src/game/campaign/catalog'
import { OPERATIONS } from '../src/game/campaign/operations'
import { createScenario, updateScenario, scenarioStatus, scenarioLayout, groundPoint, recordScenarioCommand, validScenarioSnapshot, type ScenarioId, type Point } from '../src/game/campaign/scenarios'
import { canSideObserveCell, deployTroops, fireArtillery, moveArtillery, isGroundPositionInContact } from '../src/core/mechanics/mechanic1/update'
import { createGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import { hasLineOfSight, getObservationRangeBonus, getDirectDamageTakenMultiplier } from '../src/core/maps/terrain'
import type { Base, Outpost } from '../src/core/mechanics/mechanic1/game-types'

const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
type Source=Base|Outpost

// Decisions use current public stage objectives, friendly units, public
// terrain, and enemies filtered by the player's actual observation.
// No wave schedule, hidden garrison roster, hidden gun coordinates or
// controller bookkeeping are read by this player policy.
export function playRevision4(id:ScenarioId,seed:number,seconds=900){
  const mechanic=createCampaignMechanic(id)
  const s=mechanic.init('blue',{match:createMatchConfig(MISSIONS[id].mapId,'blue',seed)})
  const r=createScenario(s,id,seed),op=OPERATIONS[id],layout=scenarioLayout(id)
  const commands:Array<{time:number;stage:number;type:string;from?:Point;to:Point;percentage?:number}>=[]
  const history:Array<{stage:number;time:number;forces:number;ownLoss:number;enemyLoss:number}>=[]
  const lastTarget=new Map<string,number>()
  let nextOrder=0,lastStage=-1,scanDirection=0
  const own=()=>s.outposts.filter(o=>o.side==='blue'&&o.ready&&o.troops>=1)
  const inbound=(p:Point)=>s.columns.filter(c=>c.side==='blue'&&distance({x:c.tx,y:c.ty},p)<1.5).reduce((n,c)=>n+c.troops,0)
  function send(source:Source,target:Point,percentage=100){
    const p=groundPoint(id,target,source)
    if(distance(source,p)<.5)return false
    if(isGroundPositionInContact(s,source))percentage=Math.min(75,percentage)
    const result=deployTroops(s,source.x,source.y,p.x,p.y,'blue',percentage)
    if(!result)return false
    recordScenarioCommand(s,r,{type:'deploy',payload:{fromX:source.x,fromY:source.y,toX:p.x,toY:p.y,percentage}})
    commands.push({time:s.gameTime,stage:r.stage,type:'deploy',from:{x:source.x,y:source.y},to:p,percentage})
    lastTarget.set(`${p.x},${p.y}`,s.gameTime)
    return true
  }
  function fire(p:Point){
    const target={x:Math.round(p.x),y:Math.round(p.y)}
    if(!fireArtillery(s,'blue',target.x,target.y))return false
    recordScenarioCommand(s,r,{type:'artillery',payload:{toX:target.x,toY:target.y}})
    commands.push({time:s.gameTime,stage:r.stage,type:'artillery',to:target});return true
  }
  function sources(p:Point,minimum=8){
    const g=op.stages[r.stage]
    return [...s.blueBases,...own()].filter(o=>o.troops>=minimum&&!o.withdrawalLocked&&distance(o,p)>1.5)
      .filter(o=>!isGroundPositionInContact(s,o))
      .filter(o=>{
        if('lastRegen'in o)return true
        if(layout.rear.some(t=>distance(t,o)<layout.radius)&&o.troops<=Math.max(g.rear??0,16))return false
        const required=(g.control??[]).filter(k=>distance(op.areas[k],o)<1.45)
        return required.every(k=>own().filter(v=>v.id!==o.id&&distance(v,op.areas[k])<1.45).reduce((n,v)=>n+v.troops,0)>=(g.min??6))
      }).sort((a,b)=>(('lastRegen'in b?25:0)+b.troops-distance(b,p)*1.5)-(('lastRegen'in a?25:0)+a.troops-distance(a,p)*1.5))
  }
  function ensure(p:Point,amount:number){
    const at=own().filter(o=>distance(o,p)<1.45).reduce((n,o)=>n+o.troops,0)+inbound(p)
    if(at>=amount)return false
    const source=sources(p)[0];if(!source)return false
    const needed=Math.max(8,amount-at)
    const percentage=([25,50,75,100].find(pct=>Math.floor(source.troops*pct/100)>=needed)??100)
    return send(source,p,percentage)
  }
  function order(){
    const g=op.stages[r.stage],st=scenarioStatus(s,r)
    const visible=[...s.outposts,...s.columns].filter(e=>e.side==='red'&&e.troops>=1&&canSideObserveCell(s,'blue',e.x,e.y))
    // An observed gun is a valid current target; unseen coordinates are never read.
    if(s.redArt.visible&&s.redArt.hp>0&&fire(s.redArt))return
    const dangerous=visible.filter(e=>e.y>=13).sort((a,b)=>b.y-a.y||b.troops-a.troops)[0]
    const target=dangerous??visible.filter(e=>'ready'in e&&e.ready).sort((a,b)=>b.troops-a.troops)[0]
    if(target&&fire(target))return
    if(dangerous){
      const guards=own().filter(o=>distance(o,dangerous)<=o.range+.1)
      if(guards.length<2){
        const support=groundPoint(id,{x:Math.round(dangerous.x)+(dangerous.x<5?1:-1),y:Math.min(18,Math.round(dangerous.y)+1)})
        if(ensure(support,18))return
      }
    }
    if(g.rear&&ensure(op.areas.rear,g.rear+3))return
    for(const key of g.recon??[]){
      if(r.observed.includes(key))continue
      const point=op.areas[key]
      const nearby=own().filter(o=>distance(o,point)<3)
      if(inbound(point)>0)continue
      const candidate=nearby.length?point:groundPoint(id,{x:point.x,y:Math.min(18,point.y+1)})
      if(ensure(candidate,18))return
    }
    const required=g.count??g.control?.length??0
    if(st.controlled.length<required){
      const options=(g.control??[]).filter(k=>!st.controlled.includes(k))
      options.sort((a,b)=>{
        const mass=(key:string)=>own().filter(o=>distance(o,op.areas[key])<3).reduce((n,o)=>n+o.troops,0)
        return mass(b)-mass(a)
      })
      for(const key of options.slice(0,Math.max(1,required-st.controlled.length)))if(ensure(op.areas[key],Math.max(22,(g.min??6)+10)))return
    }
    if(g.relocate&&!st.artReady){
      if(moveArtillery(s,'blue',layout.art.x,layout.art.y)){
        recordScenarioCommand(s,r,{type:'art_move',payload:{toX:layout.art.x,toY:layout.art.y}})
        commands.push({time:s.gameTime,stage:r.stage,type:'art_move',to:layout.art});return
      }
    }
    // Attack an observed blocking position with a second fire position. Retain
    // the current objective garrisons and rear forces when taking a source.
    const blocked=visible.filter(e=>'ready'in e&&e.ready&&e.y>=4)
      .sort((a,b)=>b.y-a.y||b.troops-a.troops)[0]
    if(blocked){
      const attackers=own().filter(o=>distance(o,blocked)<=o.range+.15)
      if(attackers.length<2){
        const side=blocked.x<5?1:-1
        const support=groundPoint(id,{x:Math.max(0,Math.min(9,Math.round(blocked.x)+side)),y:Math.min(18,Math.round(blocked.y)+1)})
        if(ensure(support,22))return
      }
    }
    if(g.battery&&s.redArt.hp>0){
      const known=r.lastKnownArt
      if(known&&s.gameTime-known.seenAt<7&&fire(known))return
      const north=own().filter(o=>o.y<=4)
      if(north.some(o=>o.x>=8)&&!s.redArt.visible)scanDirection=1
      if(north.some(o=>o.x<=1)&&!s.redArt.visible&&known&&known.x>=5)scanDirection=0
      const destination=known&&s.gameTime-known.seenAt<12?{x:Math.round(known.x),y:1}:{x:scanDirection?0:9,y:1}
      if(!inbound(destination)&&ensure(destination,22))return
      if(known&&s.gameTime-known.seenAt>=12&&north.length){
        const alternate={x:north[0].x>4?0:9,y:2}
        const source=sources(alternate,8)[0];if(source&&send(source,alternate,100))return
      }
    }
  }
  while(s.gameTime<seconds&&!['complete','failed'].includes(r.phase)){
    if(s.gameTime+1e-6>=nextOrder){order();nextOrder=s.gameTime+2.5}
    mechanic.update(s,.05);updateScenario(s,r)
    if(r.stage!==lastStage){lastStage=r.stage;history.push({stage:r.stage,time:s.gameTime,forces:scenarioStatus(s,r).force,ownLoss:s.stats.casualties.blue,enemyLoss:s.stats.casualties.red})}
    if(s.tick%200===0&&!validScenarioSnapshot(r,id,seed,createGameSnapshot(s)))throw new Error(`Invalid ${id}/${seed} at ${s.gameTime}`)
  }
  return {id,seed,phase:r.phase,stage:r.stage,time:s.gameTime,failure:r.failure,st:scenarioStatus(s,r),history,commands,ownArt:s.blueArt.hp,enemyArt:s.redArt.hp,
    completedStages:r.completedStages,lastKnownArt:r.lastKnownArt,outposts:s.outposts.map(o=>({id:o.id,side:o.side,x:o.x,y:o.y,troops:o.troops,ready:o.ready,locked:o.withdrawalLocked})),events:r.events.slice(-6)}
}

