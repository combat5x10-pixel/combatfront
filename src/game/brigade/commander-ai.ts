import {brigadierTactic,brigadierPlan} from '../tactics/brigadier'
import {applyDoctrineTuning} from '../../../shared/commander-settings.mjs'
import { knownForce } from '../../core/mechanics/mechanic1/terrain-experiment'
import {experiencedTuning} from '../../core/commander-memory'
import {enemyTuning,enemyDecisionSeconds,enemyPlanning,type EnemyTuning} from '../../core/enemy-ai'
import type { Side, GridCell } from '../../core/types'
import { armyStrength } from '../../core/mechanics/mechanic1/army-strength'
import { canSideObserveCell } from '../../core/mechanics/mechanic1/update'
import { getMapCell } from '../../core/maps/terrain'
import { type TrainingDifficulty } from '../../core/training'
import { routeAlongRoads, routeLength } from './world'
import { applyBrigadeCommand, artOf, basesOf, initialReserve, type BrigadeState, type BrigadeCommand } from './model'

/** Serializable, separate attention and command clock for each commander. */
export interface CommanderCtx {
  tactics?:import('../tactics/domain').TacticalMemory
  lastAction: number
  nextDecision: number
  lastReinforcement: number
  operation?: { sector:number; phase:'prepare'|'assault'|'exploit'; since:number; reconsiderAt:number; progress?:number; advancedAt?:number }
  stalled?: {sector:number;until:number}
}
type AIState = BrigadeState & { commanderBots?: Partial<Record<Side, CommanderCtx>> }
export const commanderActionInterval = (difficulty: TrainingDifficulty,tuning?:EnemyTuning): number =>
  enemyDecisionSeconds(tuning??enemyTuning(undefined,'brigade',difficulty),true)

function commanderContext(s: AIState, side: Side, interval: number): CommanderCtx {
  s.commanderBots ??= {}
  const saved = s.commanderBots[side]
  if (saved && Number.isFinite(saved.lastAction) && Number.isFinite(saved.nextDecision)
    && Number.isFinite(saved.lastReinforcement)) return saved
  // A resumed older snapshot begins a fresh decision, never a catch-up burst.
  return s.commanderBots[side] = { lastAction: s.time, nextDecision: s.time + interval, lastReinforcement: s.time }
}

/** One accepted order per decision: reserve allocation, changed objective, or a new assault. */
export function tickCommander(s: AIState, side: Side): BrigadeCommand | null {
  const baseTuning=enemyTuning(side==='red'?s.config.enemyProfile:undefined,'brigade',s.config.difficulty,undefined,true,s.config.defenseRules??0)
 const tuning=applyDoctrineTuning(side==='red'&&s.config.enemyProfile?baseTuning:experiencedTuning(baseTuning,s.config.briefings?.[side]?.memory),s.config.briefings?.[side]?.group)
  const plans=side==='red'?baseTuning.tacticalPlans:s.config.briefings?.[side]?.academy?.tacticalPlans?.filter(p=>p.commander==='brigadier-friendly'&&p.mode==='brigade')
  const plan=s.config.tacticalRules===1?brigadierPlan(s,side,plans):plans?.find(p=>p.mapId==='any');if(plan)Object.assign(tuning,plan.settings)
  if(plan&&!s.winner){const interval=commanderActionInterval(s.config.difficulty,tuning),ctx=commanderContext(s,side,interval);if(s.time>=ctx.nextDecision&&s.time-ctx.lastAction+1e-9>=interval){const action=brigadierTactic(s,side,ctx,plans,s.config.tacticalRules===1?tuning:undefined);if(action)return action}}
  if(enemyPlanning(tuning)>0)return tickOperationalCommander(s,side,s.config.tacticalRules===1?tuning:undefined)
  if (s.winner) return null
  const interval = commanderActionInterval(s.config.difficulty,tuning)
  const bot = commanderContext(s, side, interval)
  if (s.time + 1e-9 < bot.nextDecision || s.time - bot.lastAction + 1e-9 < interval) return null
  // Even a decision to wait consumes human attention. Missed cycles are discarded.
  bot.nextDecision = s.time + interval
  const enemy: Side = side === 'blue' ? 'red' : 'blue'
  const tie = (i: number) => (i - s.config.seed % s.config.count + s.config.count) % s.config.count
  const sectors = s.sectors.map((sec, i) => {
    const g = sec.game, art = artOf(g, side)
    const own = armyStrength(g, side).total
    const incoming = s.convoys.filter(c => c.side === side && c.to === i && c.kind === 'reinforce' && !c.paused)
      .reduce((n, c) => n + c.amount, 0)
    const observed = [...g.outposts, ...g.columns].filter(p => p.side === enemy && p.troops > 0
      && knownForce(g,side,p))
    const nearGun = observed.some(p => Math.abs(p.x - art.x) + Math.abs(p.y - art.y) < 4)
    const danger = nearGun || art.hp < 5 ? 2 : art.suppressed || observed.some(p => side === 'blue' ? p.y >= 12 : p.y <= 7) ? 1 : 0
    const progress = Math.max(0, ...g.outposts.filter(p => p.side === side && p.ready && p.troops >= 6)
      .map(p => side === 'blue' ? 19 - p.y : p.y))
    const knownEnemy = observed.reduce((n, p) => n + p.troops, 0)
    return { i, own, incoming, effective: own + incoming, danger, progress, knownEnemy, attack: !!sec.orders[side].attack }
  })
  const issue = (command: BrigadeCommand): BrigadeCommand | null => {
    if (applyBrigadeCommand(s, { side, sector: -1 }, command) !== null) return null
    bot.lastAction = s.time
    if (command.type === 'reinforce') bot.lastReinforcement = s.time
    return command
  }
  const origin = s.reserve[side].indexOf(Math.max(...s.reserve[side]))
  const amount = Math.min(50, s.reserve[side][origin] ?? 0)
  // Prevent a second shipment to a district already adequately covered by arrivals.
  const support = sectors.filter(v => v.effective < (v.danger ? 160 : v.attack ? 170 : 120))
    .sort((a, b) => b.danger - a.danger
      || (a.effective < 70 || b.effective < 70 ? a.effective - b.effective : 0)
      || Number(b.attack) - Number(a.attack)
      || b.progress - a.progress || a.effective - b.effective || tie(a.i) - tie(b.i))[0]
  if (amount > 0 && support && (support.danger > 0 || s.time - bot.lastReinforcement + 1e-9 >= interval * 2)) {
    const action = issue({ type: 'reinforce', from: origin, to: support.i, amount })
    if (action) return action
  }
  const pursuit = nextAssaultObjective(s, side)
  if (pursuit) { const action = issue(pursuit); if (action) return action }
  // Initiative starts with the first decisions, at every difficulty. No timed ceasefire.
  const candidates = sectors.filter(v => !s.sectors[v.i].orders[side].attack && !s.sectors[v.i].orders[side].retreat
    && !s.sectors[v.i].orders[side].defend && v.own >= 12)
    .sort((a, b) => a.danger - b.danger || (b.effective - b.knownEnemy) - (a.effective - a.knownEnemy)
      || b.progress - a.progress || tie(a.i) - tie(b.i))
  for (const candidate of candidates) {
    const sec = s.sectors[candidate.i], bases = basesOf(sec.game, enemy)
    const col = Math.round(bases.reduce((n, b) => n + b.x, 0) / bases.length)
    const baseRow = Math.round(bases.reduce((n, b) => n + b.y, 0) / bases.length)
    const target = { col, row: Math.max(0, Math.min(19, baseRow + (side === 'blue' ? 1 : -1))) }
    const action = issue({ type: 'order', sector: candidate.i, kind: 'attack',
      from: { col: 5, row: side === 'blue' ? 12 : 7 }, to: target, percent: 75 })
    if (action) return action
  }
  if (amount > 0 && support) return issue({ type: 'reinforce', from: origin, to: support.i, amount })
  return null
}

/** A persistent main effort, covered flanks and timed reinforcement at a human command cadence. */
function tickOperationalCommander(s:AIState,side:Side,approvedTuning?:EnemyTuning):BrigadeCommand|null {
 if(s.winner)return null
 const baseTuning=enemyTuning(side==='red'?s.config.enemyProfile:undefined,'brigade',s.config.difficulty,undefined,true,s.config.defenseRules??0)
 const tuning=approvedTuning??applyDoctrineTuning(side==='red'&&s.config.enemyProfile?baseTuning:experiencedTuning(baseTuning,s.config.briefings?.[side]?.memory),s.config.briefings?.[side]?.group)
 const interval=commanderActionInterval(s.config.difficulty,tuning),bot=commanderContext(s,side,interval)
 if(s.time+1e-9<bot.nextDecision||s.time-bot.lastAction+1e-9<interval)return null
 bot.nextDecision=s.time+interval
 const skill=enemyPlanning(tuning),enemy=side==='blue'?'red':'blue'
 const views=s.sectors.map((sec,i)=>{
  const g=sec.game,gun=artOf(g,side),own=armyStrength(g,side).total
  const visible=[...g.outposts,...g.columns,...basesOf(g,enemy)].filter(p=>p.side===enemy&&p.troops>0&&knownForce(g,side,p))
  const known=visible.reduce((n,p)=>n+p.troops,0)
  // Early warning uses only identified forces already advancing into our half.
  const approaching=visible.filter(p=>side==='red'?p.y<=10:p.y>=9).reduce((n,p)=>n+p.troops,0)
  const danger=(sec.rearThreat?.[side]?.until??0)>s.time?2:gun.hp<5||visible.some(p=>Math.max(Math.abs(p.x-gun.x),Math.abs(p.y-gun.y))<=3)?2:sec.signals?.[side]==='critical'?2:sec.signals?.[side]==='danger'||approaching>=Math.max(25,own*.3)?1:0
  const inbound=s.convoys.filter(c=>c.side===side&&(c.final??c.to)===i&&c.kind!=='rear'&&c.kind!=='withdraw'&&!c.paused)
  // Count every committed shipment, including long flank routes. Late arrivals
  // cannot replace the local response to an imminent breakthrough.
  const incoming=inbound.reduce((n,c)=>n+c.amount,0)
  const timely=inbound.filter(c=>c.duration-c.elapsed<12).reduce((n,c)=>n+c.amount,0)
  const progress=Math.max(0,...g.outposts.filter(p=>p.side===side&&p.ready&&p.troops>=10).map(p=>side==='blue'?19-p.y:p.y))
  const mobile=[...basesOf(g,side),...g.outposts.filter(p=>p.side===side&&p.ready&&!p.withdrawalLocked)].filter(p=>Math.hypot(p.x-gun.x,p.y-gun.y)<7).reduce((n,p)=>n+p.troops,0)
  const remembered=sec.rearThreat?.[side];const threat=remembered&&remembered.until>s.time?Math.max(known,remembered.force):known
  return {i,own,known:threat,danger,incoming,timely,progress,visible,mobile,approaching}
 })
 const issue=(c:BrigadeCommand)=>{if(applyBrigadeCommand(s,{side,sector:-1},c)!==null)return null;bot.lastAction=s.time;if(c.type==='reinforce')bot.lastReinforcement=s.time;return c}
 const support=(target:number,amount:number)=>{
  const origins=s.reserve[side].map((available,i)=>({i,available,distance:available?routeLength(routeAlongRoads({kind:'rear',index:i,side},{kind:'district',index:target,side},s.config.count,s.config.worldLayout??1)):Infinity})).filter(p=>p.available>0).sort((a,b)=>a.distance-b.distance)
  for(const origin of origins){const c=issue({type:'reinforce',from:origin.i,to:target,amount:Math.min(origin.available,Math.max(1,Math.ceil(amount)))});if(c)return c}
  return null
 }
 const crises=views.filter(v=>v.danger===2||v.danger===1&&v.known>v.mobile*.6).sort((a,b)=>b.danger-a.danger||(a.mobile+a.timely-a.known)-(b.mobile+b.timely-b.known))
 const crisis=crises[0]
 for(const crisis of crises){
  const deficit=Math.max(150,crisis.known*(1+tuning.coordination/100))-crisis.mobile*.65-crisis.incoming
  const attacked=s.sectors[crisis.i].orders[side].attack
  if(attacked){const c=issue({type:'clear',sector:crisis.i,kind:'attack'});if(c)return c}
  if(deficit>10){const reinforced=support(crisis.i,Math.min(200,Math.max(50,deficit)));if(reinforced)return reinforced}
  // If no operational reserve remains, use a safe unengaged donor through the real road logistics.
  if(deficit>10&&skill>=2&&tuning.coordination>=40){for(const donor of views.filter(v=>v.i!==crisis.i&&!v.danger&&v.own>180).sort((a,b)=>Math.abs(a.i-crisis.i)-Math.abs(b.i-crisis.i))){
   const g=s.sectors[donor.i].game,p=g.outposts.filter(p=>p.side===side&&p.ready&&p.troops>=40&&!p.withdrawalLocked&&!donor.visible.some(e=>Math.max(Math.abs(e.x-p.x),Math.abs(e.y-p.y))<=2)).sort((a,b)=>b.troops-a.troops)[0]
   if(p){
    const zone=s.sectors[donor.i].orders[side].reserve
    if(!zone||Math.hypot(p.x-zone.to.col,p.y-zone.to.row)>(zone.radius??1.4)){const c=issue({type:'order',sector:donor.i,kind:'reserve',from:{col:p.x,row:p.y},to:{col:p.x,row:p.y},amount:Math.min(60,Math.floor(p.troops/2)),percent:50,radius:1,shape:'area'});if(c)return c}
    const c=issue({type:'transfer',sector:donor.i,to:crisis.i,percent:50,sourceId:p.id,amount:Math.min(60,Math.floor(p.troops/2))});if(c)return c
   }
  }}
 }
 // Lack of advance is evidence, not a reason to feed the same axis forever.
 const prior=bot.operation
 if(prior){
  const progress=views[prior.sector].progress
  if(prior.progress===undefined||progress>prior.progress+.5){prior.progress=progress;prior.advancedAt=s.time}
  if(prior.phase!=='prepare'&&s.time-(prior.advancedAt??prior.since)>=18){
   bot.stalled={sector:prior.sector,until:s.time+35};prior.reconsiderAt=s.time
  }
 }
 if(!bot.operation||bot.operation.reconsiderAt<=s.time||views[bot.operation.sector].danger>0){
  const origin=s.reserve[side].indexOf(Math.max(...s.reserve[side]))
  const value=(v:typeof views[number])=>Math.min(220,v.own)-v.known*tuning.concentration/100+v.progress*9-v.danger*200-routeLength(routeAlongRoads({kind:'rear',index:origin,side},{kind:'district',index:v.i,side},s.config.count,s.config.worldLayout??1))*.25+(side==='red'&&s.enemyMainEffort?.until!>s.time&&s.enemyMainEffort?.sector===v.i?35:0)-(bot.stalled?.sector===v.i&&bot.stalled.until>s.time?350:0)
  const tie=(i:number)=>(i-s.config.seed%s.config.count+s.config.count)%s.config.count
  const best=[...views].sort((a,b)=>value(b)-value(a)||tie(a.i)-tie(b.i))[0]
  if(!bot.operation||views[bot.operation.sector].danger>0||value(best)>value(views[bot.operation.sector])+25)bot.operation={sector:best.i,phase:'prepare',since:s.time,reconsiderAt:s.time+12,progress:best.progress,advancedAt:s.time}
  else bot.operation.reconsiderAt=s.time+12
 }
 const op=bot.operation,v=views[op.sector],sec=s.sectors[v.i],g=sec.game
 if(op.phase==='prepare'&&sec.orders[side].attack)op.phase='assault'
 // Local battalions retain initiative on every district. Brigade reserve is a
 // separate contingency, with real road travel to both wings before a crisis.
 if(crisis&&v.i===crisis.i)return null
 const rearInFlight=s.convoys.filter(c=>c.side===side&&c.kind==='rear'&&!c.paused)
 const held=s.reserve[side].reduce((n,x)=>n+x,0)+rearInFlight.reduce((n,c)=>n+c.amount,0)
 const reserveFloor=(s.config.startingReserve??initialReserve(s.config.count))*tuning.reservePercent/100
 if(skill>=2&&tuning.coordination>=40&&!crisis){
  const wingTarget=Math.max(25,Math.floor(reserveFloor/2)),center=Math.floor(s.config.count/2)
  for(const wing of [0,s.config.count-1]){
   const positioned=s.reserve[side][wing]+rearInFlight.filter(c=>c.to===wing).reduce((n,c)=>n+c.amount,0)
   const available=s.reserve[side][center]
   if(positioned<wingTarget&&available>=25&&held>=reserveFloor){
    const c=issue({type:'rear',from:center,to:wing,amount:Math.min(available,wingTarget-positioned)});if(c)return c
   }
  }
 }
 const offensiveSupport=(amount:number)=>{
  if(amount<25||crisis||bot.stalled?.sector===v.i&&bot.stalled.until>s.time)return null
  const spendable=Math.floor(held-reserveFloor)
  return spendable>=25?support(v.i,Math.min(amount,spendable)):null
 }
 const concentration=crisis&&tuning.coordination>=80?100:120+tuning.aggression*1.7
 if(op.phase==='prepare'&&v.own+v.incoming<Math.max(concentration,v.known*tuning.concentration/100)){
  const c=offensiveSupport(Math.min(skill===3?180:100,Math.max(concentration,v.known*tuning.concentration/100)-v.own-v.incoming));if(c)return c
  if(v.incoming>0&&s.time-op.since<40)return null
 }
 if(op.phase==='prepare'&&v.incoming>0&&v.own<Math.max(concentration,v.known*tuning.concentration/100)&&s.time-op.since<60)return null
 if(sec.orders[side].defend){const c=issue({type:'clear',sector:v.i,kind:'defend'});if(c)return c}
 sec.doctrine??={};sec.doctrine[side]={...sec.doctrine[side],reservePercent:tuning.reservePercent,attackPercent:sec.doctrine[side]?.attackPercent??(tuning.aggression>=65?75:50)}
 if(!sec.orders[side].attack){
  const staffAdvice=side==='red'?sec.enemyAdvice:sec.friendlyAdvice
  const advice=staffAdvice&&staffAdvice.until>s.time?staffAdvice.plan:undefined
  const targetDepth=advice?.posture==='attack'?advice.depth:skill===1?12:Math.round(11+tuning.aggression/20),row=side==='blue'?19-targetDepth:targetDepth
  const cells=Array.from({length:10},(_,col)=>({col,row})).filter(p=>getMapCell(g.match.mapId,p.col,p.row).layers.passable&&!basesOf(g,enemy).some(b=>b.x===p.col&&b.y===p.row))
  const value=(p:GridCell)=>v.visible.reduce((n,e)=>n+e.troops/(1+Math.abs(e.x-p.col)+Math.abs(e.y-p.row)),0)*(.5+tuning.flank/40)+({none:2,light:1,strong:0}[getMapCell(g.match.mapId,p.col,p.row).layers.cover]??1)*10
  cells.sort((a,b)=>value(a)-value(b)+(advice?(Math.abs(a.col-advice.axis)-Math.abs(b.col-advice.axis))*2:0)||a.col-b.col)
  if(cells[0]){const c=issue({type:'order',sector:v.i,kind:'attack',from:{col:cells[0].col,row:side==='blue'?15:4},to:cells[0],percent:75,shape:'line'});if(c){op.phase='assault';op.advancedAt=s.time;op.progress=v.progress;return c}}
 }
 const pursuit=nextAssaultObjective(s,side);if(pursuit){const c=issue(pursuit);if(c){op.phase='exploit';return c}}
 if(v.incoming<30&&v.own<Math.max(concentration,v.known*tuning.concentration/100))return offensiveSupport(Math.min(100,Math.max(25,concentration-v.own)))
 return null
}

/** Pick one continuation, without issuing a whole-front batch of orders. */
function nextAssaultObjective(s: BrigadeState, side: Side): BrigadeCommand | null {
  const enemy = side === 'blue' ? 'red' : 'blue', rear = enemy === 'blue' ? 19 : 0
  const forward = (row: number) => side === 'red' ? row : 19 - row
  for (let i = 0; i < s.sectors.length; i++) {
    const sec = s.sectors[i], g = sec.game, order = sec.orders[side].attack
    if (!order) continue
    const spearheads = g.outposts.filter(p => p.side === side && p.ready && p.troops >= 6 && forward(p.y) >= 14)
      .sort((a, b) => b.troops - a.troops)
    if (!spearheads.length) continue
    const source = spearheads[0], gun = artOf(g, enemy)
    let target: GridCell | null = null
    if (gun.hp > 0 && knownForce(g,side,gun)) {
      target = { col: Math.round(gun.x), row: Math.round(gun.y) }
    } else if (sec.searchedGunCells?.[side] || spearheads.some(p => Math.abs(p.x - order.to.col) + Math.abs(p.y - order.to.row) <= 2)) {
      sec.searchedGunCells ??= {}; const seen = sec.searchedGunCells[side] ??= []
      const candidates: GridCell[] = []
      for (let col = 0; col < 10; col++) candidates.push({ col, row: rear })
      for (let n = 1; n <= 4; n++) candidates.push({ col: 0, row: rear + (enemy === 'blue' ? -n : n) }, { col: 9, row: rear + (enemy === 'blue' ? -n : n) })
      for (const p of candidates) if (canSideObserveCell(g, side, p.col, p.row) && !seen.includes(`${p.col},${p.row}`)) seen.push(`${p.col},${p.row}`)
      let unchecked = candidates.filter(p => !seen.includes(`${p.col},${p.row}`) && getMapCell(g.match.mapId, p.col, p.row).layers.passable)
      if (!unchecked.length) { seen.length = 0; unchecked = candidates.filter(p => getMapCell(g.match.mapId, p.col, p.row).layers.passable) }
      unchecked.sort((a, b) => (Math.abs(source.x - a.col) + Math.abs(source.y - a.row)) - (Math.abs(source.x - b.col) + Math.abs(source.y - b.row)))
      target = unchecked[0] ?? null
    }
    if (target && (target.col !== order.to.col || target.row !== order.to.row)) return {
      type: 'order', sector: i, kind: 'attack', from: order.from, to: target, percent: order.percent,
    }
  }
  return null
}
