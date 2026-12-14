/** AI order tempo (tempoRules:1). A controller with this marker may give at
 * most a fixed number of orders in any sliding 10 s window and reacts to a new
 * observation no earlier than 0.25 s after the decision that first saw it.
 * Counted: every accepted order (deploy including a merge into an own group,
 * artillery fire, artillery move) and a decision whose orders the engine
 * refused. Player orders are never limited. The rules never change the
 * simulation: they only decide whether and which ordinary order is given.
 *
 * Order value hook: every order the controller is about to give is scored
 * (`orderValue`). While the budget is plentiful every legal order passes; as it
 * runs out only higher-value orders are admitted, so the last orders of a
 * window are spent on rescue, interception and fire rather than on merging a
 * tiny group into a post that already stands there. A later doctrine layer
 * extends the score through `OrderValueHook` without changing this budget. */
import type {GameState} from './game-types'
import type {Side} from '../../types'
import type {TrainingDifficulty} from '../../training'

/** Controllers without this marker (saved battles, academy proofs, tournament
 * ladders, championship and brigade controllers) keep their historical tempo. */
export const TEMPO_RULES = 1 as const
export const TEMPO_WINDOW_SECONDS = 10
export const TEMPO_REACTION_SECONDS = .25
/** A stream of new contacts cannot postpone a due decision beyond this. */
export const TEMPO_MAX_HOLD_SECONDS = .5
export const TEMPO_LIMITS:Readonly<Record<TrainingDifficulty,number>> = {basic:4,tactical:5,adaptive:6,exam:8}
/** A deploy of fewer troops into an own group is a low-value merge. */
export const TEMPO_TINY_GROUP = 10

export interface TempoMemory {
  /** Times of counted orders still inside the window, ascending. */
  orders:number[]
  /** Last decision time that saw a new contact or own gun damage. */
  eventAt?:number
  /** First time the current due decision was postponed for reaction. */
  holdSince?:number
}

/** Which branch of the controller is about to spend the order. */
export type TempoStage = 'command'|'rescue'|'finale'|'threat'|'fire'|'recovery'|'reconnaissance'|'assembly'|'perimeter'|'plan'|'routine'|'doctrine'

export interface OrderCandidate {
  type:'deploy'|'artillery'|'art_move'
  side:Side
  to:{x:number;y:number}
  from?:{x:number;y:number}
  /** Troops a deploy would move. */
  count?:number
  /** Target cell already holds or awaits an own group (deploy only). */
  merge?:boolean
}
/** Doctrine extension point: receives this layer's value and returns the final
 * one. A hook value of 0 (or less) vetoes the order whatever the remaining
 * budget: the doctrine layer (doctrineRules:1) uses it for orders that do not
 * serve the current plan. Without a hook nothing is ever vetoed. */
export type OrderValueHook = (candidate:OrderCandidate,value:number,state:GameState,stage:TempoStage)=>number

/** One decision's view of the budget; shared by reference through every copy of the control. */
export interface TempoDecision {
  limit:number
  /** Counted orders already in the window when the decision began. */
  used:number
  accepted:number
  rejected:number
  /** Orders the value ranking declined to spend budget on. */
  declined:number
  stage:TempoStage
  hook?:OrderValueHook
}

/** Base value of an order by the branch that gives it. Safety and explicit
 * commands are worth a full order; routine placement is the first to wait. */
export const STAGE_VALUE:Readonly<Record<TempoStage,number>> = {
  command:1,rescue:1,finale:1,threat:.9,fire:.6,recovery:.5,reconnaissance:.55,assembly:.5,plan:.5,perimeter:.4,routine:.4,
  /** Orders of the current doctrine plan (doctrineRules:1 only). */
  doctrine:.8,
}

export function tempoLimit(difficulty:TrainingDifficulty):number { return TEMPO_LIMITS[difficulty]??TEMPO_LIMITS.basic }

export function restoreTempoMemory(value:unknown):TempoMemory {
  const saved=value&&typeof value==='object'?value as Partial<TempoMemory>:{}
  const orders=Array.isArray(saved.orders)?saved.orders.filter(t=>typeof t==='number'&&Number.isFinite(t)&&t>=0).slice(-64).sort((a,b)=>a-b):[]
  return {orders,
    ...(Number.isFinite(saved.eventAt)&&saved.eventAt!>=0?{eventAt:saved.eventAt}:{}),
    ...(Number.isFinite(saved.holdSince)&&saved.holdSince!>=0?{holdSince:saved.holdSince}:{})}
}

/** Orders still counted at `now` (window is half-open: an order exactly 10 s old has expired). */
export function tempoUsed(memory:TempoMemory,now:number):number {
  while(memory.orders.length&&memory.orders[0]<=now-TEMPO_WINDOW_SECONDS+1e-9)memory.orders.shift()
  return memory.orders.length
}
export function tempoExhausted(memory:TempoMemory,limit:number,now:number):boolean { return tempoUsed(memory,now)>=limit }

/** Remember that this decision saw something new. */
export function noteTempoEvent(memory:TempoMemory,now:number):void { memory.eventAt=now }

/** True while a due decision must still wait for the reaction delay. */
export function tempoHold(memory:TempoMemory,now:number):boolean {
  if(memory.eventAt===undefined||now-memory.eventAt>=TEMPO_REACTION_SECONDS-1e-9){delete memory.holdSince;return false}
  memory.holdSince??=now
  if(now-memory.holdSince>=TEMPO_MAX_HOLD_SECONDS-1e-9){delete memory.holdSince;return false}
  return true
}

export function beginTempoDecision(memory:TempoMemory,limit:number,now:number,hook?:OrderValueHook):TempoDecision {
  return {limit,used:tempoUsed(memory,now),accepted:0,rejected:0,declined:0,stage:'routine',...(hook?{hook}:{})}
}

/** Score an order. Values are in [0, 1]; the hook may re-rank them. */
export function orderValue(state:GameState,candidate:OrderCandidate,stage:TempoStage,hook?:OrderValueHook):number {
  let value=STAGE_VALUE[stage]
  if(candidate.type==='deploy'&&candidate.merge&&value<1)value*=(candidate.count??0)<TEMPO_TINY_GROUP?.25:.75
  if(hook)value=hook(candidate,value,state,stage)
  return Number.isFinite(value)?Math.max(0,Math.min(1,value)):0
}

/** Minimum value worth spending one of the `remaining` orders on. */
export function minimumOrderValue(remaining:number,limit:number):number {
  const share=remaining/Math.max(1,limit)
  return share>.5?0:share>.25?.3:.55
}

/** Decide before the engine is asked. Declined orders are not counted. */
export function admitOrder(state:GameState,decision:TempoDecision,candidate:OrderCandidate):boolean {
  const remaining=decision.limit-decision.used-decision.accepted
  if(remaining<=0){decision.declined++;return false}
  const value=orderValue(state,candidate,decision.stage,decision.hook)
  if(decision.hook&&value<=0||value<minimumOrderValue(remaining,decision.limit)){decision.declined++;return false}
  return true
}

/** Record the decision's orders in the window. A decision that only received
 * engine refusals counts as one (rejected) order. */
export function finishTempoDecision(memory:TempoMemory,decision:TempoDecision,returned:number,now:number):number {
  const counted=Math.max(decision.accepted,returned)+(Math.max(decision.accepted,returned)===0&&decision.rejected>0?1:0)
  for(let i=0;i<counted;i++)memory.orders.push(now)
  return counted
}

/** The target cell holds or awaits an own group: a deploy there merges. */
export function isMergeTarget(state:GameState,side:Side,x:number,y:number):boolean {
  const bases=side==='red'?state.redBases:state.blueBases
  return bases.some(b=>b.x===x&&b.y===y)
    ||state.outposts.some(p=>p.side===side&&p.troops>0&&p.x===x&&p.y===y)
    ||state.columns.some(c=>c.side===side&&!c.arrived&&c.tx===x&&c.ty===y)
}
