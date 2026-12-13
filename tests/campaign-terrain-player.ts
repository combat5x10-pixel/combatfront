import {createGameSnapshot} from '../src/core/mechanics/mechanic1/snapshot';
import { createMatchConfig } from '../src/core/match';
import { createCampaignMechanic } from '../src/game/campaign/mechanic';
import { MISSIONS } from '../src/game/campaign/catalog';
import { OPERATIONS } from '../src/game/campaign/operations';
import { createScenario, validScenarioSnapshot, scenarioLayout, scenarioStatus, recordScenarioCommand, updateScenario, groundPoint, areaControl, type ScenarioId,type Point } from '../src/game/campaign/scenarios';
import { canSideObserveCell, deployTroops, fireArtillery, isGroundPositionInContact, moveArtillery } from '../src/core/mechanics/mechanic1/update';
const dist=(a:any,b:any)=>Math.hypot(a.x-b.x,a.y-b.y);
export function playTerrain(id:ScenarioId,seed:number){
 const mech=createCampaignMechanic(id),s=mech.init('blue',{match:createMatchConfig(MISSIONS[id].mapId,'blue',seed)}),r=createScenario(s,id,seed),op=OPERATIONS[id],layout=scenarioLayout(id);
 const log:any[]=[];let lastOrder=-3,lastStage=-1;
 function deploy(from:any,target:any,pct=100){if(!from)return false;const to=groundPoint(id,target,from);if(dist(from,to)<.5)return false;const result=deployTroops(s,from.x,from.y,to.x,to.y,'blue',pct);if(result){recordScenarioCommand(s,r,{type:'deploy',payload:{fromX:from.x,fromY:from.y,toX:to.x,toY:to.y,percentage:pct}});if(log.length<300)log.push([Math.floor(s.gameTime),r.stage,'deploy',[from.x,from.y],[to.x,to.y],pct]);}return !!result}
 function order(){
  const goal=op.stages[r.stage];const st=scenarioStatus(s,r);
  const own=s.outposts.filter(o=>o.side==='blue'&&o.ready&&o.troops>=1);
  const reds=[...s.outposts,...s.columns].filter(o=>o.side==='red'&&o.troops>=1&&canSideObserveCell(s,'blue',o.x,o.y));
  const cohort=(o:any)=>(r.ledger[o.id]??0)>0;
  const incoming=(p:any)=>s.columns.filter(c=>c.side==='blue'&&dist({x:c.tx,y:c.ty},p)<=1.45).reduce((n,c)=>n+c.troops,0);
  const stationed=(p:any)=>own.filter(o=>dist(o,p)<=1.45).reduce((n,c)=>n+c.troops,0);
  const candidates=(p:any,min=8)=>[...s.blueBases.filter(b=>b.troops>=min),...own.filter(o=>o.troops>=min&&!o.withdrawalLocked&&!cohort(o)&&!isGroundPositionInContact(s,o)&&dist(o,p)>1.5)].sort((a,b)=>{
   const abase=s.blueBases.some(x=>x.id===a.id),bbase=s.blueBases.some(x=>x.id===b.id);return Number(bbase)-Number(abase)||b.troops-a.troops;
  });
  const use=(p:any,pct=100,min=8)=>{for(const source of candidates(p,min)){let rate=pct;const isGoal=(goal.control??[]).some(k=>dist(source,op.areas[k])<1.45);if(isGoal&&source.troops*(100-rate)/100<(goal.min??6)){if(source.troops>=2*(goal.min??6))rate=50;else continue;}if(deploy(source,p,rate))return true;}return false};
  if(goal.relocate&&!st.artReady&&!s.blueArt.moving){if(moveArtillery(s,'blue',layout.art.x,layout.art.y)){recordScenarioCommand(s,r,{type:'art_move',payload:{toX:layout.art.x,toY:layout.art.y}});return}}
  if(goal.evacuate || id==='09' && r.stage>=1){
   const group=own.filter(cohort).sort((a,b)=>b.troops-a.troops)[0];if(group&&!group.withdrawalLocked){const to=[...layout.rear].sort((a,b)=>dist(group,a)-dist(group,b))[0];if(deploy(group,to,isGroundPositionInContact(s,group)?75:100))return;}
   if(group?.withdrawalLocked&&incoming(group)<12&&use(group))return;
  }
  if(MISSIONS[id].blueArt&&s.blueArtReload<=0){const target=s.redArt.visible&&s.redArt.hp>0?s.redArt:[...reds].sort((a,b)=>Number('path'in a)-Number('path'in b)||b.y-a.y||b.troops-a.troops)[0];if(target&&fireArtillery(s,'blue',Math.round(target.x),Math.round(target.y))){recordScenarioCommand(s,r,{type:'artillery',payload:{toX:Math.round(target.x),toY:Math.round(target.y)}});return;}}
  // Reinforce exposed own groups before assigning fresh objectives.
  for(const threatened of own){const danger=reds.filter(e=>dist(e,threatened)<=3).reduce((n,e)=>n+e.troops,0);if(danger>threatened.troops*.8&&incoming(threatened)<12){if(use(threatened))return;}}
  const recon=(goal.recon??[]).find(k=>!r.observed.includes(k)&&incoming(op.areas[k])<5);
  if(recon&&use(op.areas[recon],50,12))return;
  if(st.controlled.length<(goal.count??goal.control?.length??0)){
   const options=(goal.control??[]).filter(k=>!st.controlled.includes(k)).sort((a,b)=>stationed(op.areas[b])+incoming(op.areas[b])-stationed(op.areas[a])-incoming(op.areas[a]));
   for(const key of options){const p=op.areas[key];if(incoming(p)>=(goal.min??6)+12)continue;if(use(p,100,10))return;}
  }
  if(goal.rear&&st.rear+layout.rear.reduce((n,p)=>n+incoming(p),0)<goal.rear){if(use(op.areas.rear,50,12))return;}
  if(goal.battery&&s.redArt.hp>0){const p=r.lastKnownArt?{x:r.lastKnownArt.x,y:Math.max(1,r.lastKnownArt.y)}:{x:9,y:1};if(incoming(p)<12&&use(p))return;}
 }
 for(let i=0;i<14000&&r.phase!=='complete'&&r.phase!=='failed';i++){
  if(r.stage!==lastStage){lastStage=r.stage;}
  if(s.gameTime-lastOrder>=2.5){order();lastOrder=s.gameTime;}
  mech.update(s,.1);updateScenario(s,r);
  if(i%100===0){const snap=createGameSnapshot(s);if(!validScenarioSnapshot(r,id,seed,snap))throw new Error('Invalid midstage save '+id+'/'+seed+' t='+s.gameTime+' '+JSON.stringify(r));const restored=mech.init('blue',{match:s.match});if(!mech.hydrateSnapshot(restored,snap,'blue'))throw new Error('Hydrate failed');createScenario(restored,id,seed,structuredClone(r));}
 }
 return {completedStages:r.completedStages,commands:r.commands,id,seed,phase:r.phase,time:Math.round(s.gameTime),stage:r.stage,reason:r.failure,st:scenarioStatus(s,r),evacuated:r.evacuated,own:s.outposts.filter(o=>o.side==='blue').map(o=>[o.id,o.x,o.y,Math.round(o.troops),o.withdrawalLocked]),columns:s.columns.filter(o=>o.side==='blue').map(o=>[o.id,o.x,o.y,o.tx,o.ty,Math.round(o.troops)]),visible:[...s.outposts,...s.columns].filter(o=>o.side==='red'&&canSideObserveCell(s,'blue',o.x,o.y)).map(o=>[o.id,o.x,o.y,Math.round(o.troops)]),events:r.events.slice(-8),log:log.slice(-15)};
}
