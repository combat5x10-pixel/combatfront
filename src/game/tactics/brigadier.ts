import {applyBrigadeCommand,artOf,basesOf,type BrigadeState,type BrigadeCommand} from '../brigade/model'
import {knownForce,reportedGun} from '../../core/mechanics/mechanic1/terrain-experiment'
import {getMapCell} from '../../core/maps/terrain'
import type {EnemyTuning} from '../../core/enemy-ai'
import {GRID} from '../../core/mechanics/mechanic1/config'
import type {Side} from '../../core/types'
import type {TacticalMemory,TacticalPlan} from './domain'
import type {CommanderCtx} from '../brigade/commander-ai'
/** The staff plan uses real district orders and road reserves, never teleports
 * troops and never receives hidden enemy observations. */
function staffViews(s:BrigadeState,side:Side){
 const enemy=side==='blue'?'red':'blue'
 const views=s.sectors.map((sec,i)=>{const g=sec.game,gun=artOf(g,side),own=[...basesOf(g,side),...g.outposts.filter(p=>p.side===side)],visible=[...basesOf(g,enemy),...g.outposts,...g.columns].filter(p=>p.side===enemy&&p.troops>0&&knownForce(g,side,p));return {i,sec,gun,enemyGun:reportedGun(g,side),own:own.reduce((n,p)=>n+p.troops,0),known:visible.reduce((n,p)=>n+p.troops,0),rear:visible.some(p=>Math.hypot(p.x-gun.x,p.y-gun.y)<5),flank:visible.some(p=>(p.x<2||p.x>7)&&(side==='blue'?p.y>9:p.y<10)),progress:Math.max(0,...own.filter(p=>p.troops>=5).map(p=>side==='blue'?19-p.y:p.y)),losses:g.stats.casualties[side]}})
 return views
}
/** Plan selection and its numeric settings use the same observed district. */
export function brigadierPlan(s:BrigadeState,side:Side,plans:TacticalPlan[]|undefined):TacticalPlan|undefined {
 if(!plans?.length)return
 if(plans.every(p=>p.mapId==='any'))return plans[0]
 const best=staffViews(s,side).sort((a,b)=>(b.own-b.known)-(a.own-a.known))[0]
 return plans?.find(p=>p.mapId===best.sec.game.match.mapId)??plans?.find(p=>p.mapId==='any')
}
export function brigadierTactic(s:BrigadeState,side:Side,bot:CommanderCtx,plans:TacticalPlan[]|undefined,tuning?:EnemyTuning):BrigadeCommand|null {
 if(!plans?.length)return null
 const views=staffViews(s,side)
 const threat=views.filter(v=>v.rear||v.gun.suppressed).sort((a,b)=>b.known-a.known)[0],best=[...views].sort((a,b)=>(b.own-b.known)-(a.own-a.known))[0]
 const plan=plans.find(p=>p.mapId===best.sec.game.match.mapId)??plans.find(p=>p.mapId==='any');if(!plan)return null
 if(bot.tactics&&(bot.tactics.planId!==plan.id||bot.tactics.version!==plan.version))delete bot.tactics
 const m:TacticalMemory=bot.tactics??={side,planId:plan.id,version:plan.version,lastDecision:-1,lastProgress:s.time,progress:0,lastOrders:{},events:[],dropped:0}
 const progress=Math.max(...views.map(v=>v.progress));if(progress>m.progress+.5){m.progress=progress;m.lastProgress=s.time}
 const branch=plan.branches.find(b=>s.time>=b.after&&s.time-(m.lastOrders[b.id]??-Infinity)>=b.cooldown&&({rear:!!threat,flank:views.some(v=>v.flank),opening:s.time<=b.threshold,no_contact:views.every(v=>!v.known),pressure:views.some(v=>v.known>v.own*b.threshold/100),losses:views.some(v=>v.losses>(v.losses+v.own)*b.threshold/100),stalled:s.time-m.lastProgress>=b.threshold,advantage:best.known>0&&best.own>=best.known*b.threshold/100,exhausted:s.reserve[side].every(n=>n<=0),gun_seen:views.some(v=>!!v.enemyGun),always:true}[b.when]))
 if(!branch)return null
 m.lastOrders[branch.id]=s.time
 const v=branch.when==='gun_seen'?views.find(v=>!!v.enemyGun)??best:branch.action==='defend'?threat??views.find(v=>v.flank)??best:best
 const record=(status:'ordered'|'blocked',reason:string,action?:BrigadeCommand)=>{
  if(s.config.tacticalRules===1&&branch.when==='gun_seen'&&v.enemyGun){
   const age=Math.max(0,v.sec.game.time-v.enemyGun.observedAt)
   reason+=` ${age<1e-6?'Текущее наблюдение':'Последняя известная позиция'} орудия ${String.fromCharCode(65+v.enemyGun.x)}${v.enemyGun.y+1}; давность донесения ${age.toFixed(1)} с.`
  }
  m.events.push({seconds:s.time,planId:plan.id,version:plan.version,commander:plan.commander,branch:branch.id,condition:branch.when,status,reason,action});if(m.events.length>600){m.events.shift();m.dropped++}}
 let command:BrigadeCommand
 if(branch.action==='defend'){
  const from=s.reserve[side].indexOf(Math.max(...s.reserve[side])),amount=Math.min(s.reserve[side][from],Math.max(10,Math.ceil(v.known-v.own*.5)))
  const incoming=s.convoys.some(c=>c.side===side&&c.to===v.i&&c.kind==='reinforce'&&!c.paused)
  if(amount>0&&!incoming)command={type:'reinforce',from,to:v.i,amount}
  else command={type:'order',sector:v.i,kind:'defend',from:{col:1,row:side==='blue'?14:5},to:{col:8,row:side==='blue'?12:7},percent:branch.percent}
 }else{
  const x=branch.when==='gun_seen'?Math.round(v.enemyGun!.x):branch.action==='flank'?(branch.axis<5?8:1):branch.axis,d=branch.when==='gun_seen'?(side==='blue'?19-Math.round(v.enemyGun!.y):Math.round(v.enemyGun!.y)):branch.action==='press'?Math.min(18,Math.max(v.progress+3,branch.depth)):branch.depth
  command={type:'order',sector:v.i,kind:branch.action==='regroup'?'reserve':'attack',from:{col:5,row:side==='blue'?17:2},to:{col:x,row:side==='blue'?19-d:d},percent:branch.percent}
  if(branch.action==='regroup'&&s.config.tacticalRules===1){
   const amount=Math.min(99,Math.floor(v.own*branch.percent/100))
   if(amount<1){record('blocked','Нет бойцов для перегруппировки.');return null}
   const target=command.to,bases=[...v.sec.game.blueBases,...v.sec.game.redBases]
   const cells=Array.from({length:GRID.cols*GRID.rows},(_,i)=>({col:i%GRID.cols,row:Math.floor(i/GRID.cols)}))
    .filter(p=>getMapCell(v.sec.game.match.mapId,p.col,p.row).layers.passable&&!bases.some(b=>b.x===p.col&&b.y===p.row))
    .sort((a,b)=>Math.abs(a.col-target.col)+Math.abs(a.row-target.row)-Math.abs(b.col-target.col)-Math.abs(b.row-target.row)||a.row-b.row||a.col-b.col)
   if(!cells.length){record('blocked','Нет доступной клетки сбора вне базы.');return null}
   command={...command,to:cells[0],amount}
  }
  const current=branch.action==='regroup'?v.sec.orders[side].reserve:v.sec.orders[side].attack
  if(current?.to.col===command.to.col&&current?.to.row===command.to.row)return null
 }
 const error=applyBrigadeCommand(s,{side,sector:-1},command)
 if(error!==null){record('blocked',s.config.tacticalRules===1?`Приказ не принят: ${error}`:'Движок отклонил штабной приказ.',s.config.tacticalRules===1?structuredClone(command):undefined);return null}
 record('ordered','Штабной приказ принят; исполнение районов проверяется по повтору.',structuredClone(command));bot.lastAction=s.time;bot.nextDecision=s.time+Math.max(.1,(tuning?.commanderDecisionMs??plan.settings.commanderDecisionMs??3000)/1000);return command
}
