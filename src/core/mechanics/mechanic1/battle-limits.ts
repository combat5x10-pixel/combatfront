import type {BattleScenario} from '../../scenario'
import type {GameState,Side} from './game-types'

export const TRAINING_REINFORCEMENTS = 300
/** Test actual surviving troops, not rounded UI totals. Arrived columns have
 * already transferred their survivors into bases/outposts. */
export function hasGroundForces(g:GameState):boolean {
 return g.blueBases.some(p=>p.troops>0)||g.redBases.some(p=>p.troops>0)||g.outposts.some(p=>p.troops>0)
  || g.columns.some(p=>!p.arrived&&p.troops>0)
}
export function exhaustedGroundBattle(g:GameState):boolean {
 return (g.match.battleLimits===1||!!g.match.scenario)&&g.blueArt.hp>0&&g.redArt.hp>0
  && reinforcementRemaining(g,'blue')===0&&reinforcementRemaining(g,'red')===0&&!hasGroundForces(g)
}
export interface BattleBudget {
 revision:1
 used:Record<Side,number>
 /** Old unlimited battles retain their actual elapsed time and history. */
 legacy?:{atSeconds:number;estimatedUsed:Record<Side,number>}
}
function estimatedUsed(g:GameState,side:Side):number {
 const bases=side==='blue'?g.blueBases:g.redBases
 const live=[...bases,...g.outposts.filter(p=>p.side===side),...g.columns.filter(p=>p.side===side&&!p.arrived)].reduce((n,p)=>n+Math.max(0,p.troops),0)
 return Math.max(0,Math.ceil(live+(g.stats.casualties[side]??0)-100-1e-6))
}
/** Only training/championship entry points opt in. Never reset a saved budget. */
export function enableTrainingLimits(g:GameState):void {
 g.match={...g.match,battleLimits:1}
 if(g.battleBudget)return
 const estimated={blue:estimatedUsed(g,'blue'),red:estimatedUsed(g,'red')}
 g.battleBudget={revision:1,used:{blue:Math.min(300,estimated.blue),red:Math.min(300,estimated.red)},...(g.time>0?{legacy:{atSeconds:g.time,estimatedUsed:estimated}}:{})}
}
export function reinforcementRemaining(g:GameState,side:Side):number {
 if(g.match.battleLimits!==1&&!g.match.scenario)return Infinity
 if(!g.battleBudget)enableTrainingLimits(g)
 return Math.max(0,(g.match.scenario?.reserves[side]??TRAINING_REINFORCEMENTS)-g.battleBudget!.used[side])
}
export function accountReinforcements(g:GameState,side:Side,amount:number):void {
 if(g.match.battleLimits!==1&&!g.match.scenario)return
 if(!g.battleBudget)enableTrainingLimits(g)
 g.battleBudget!.used[side]+=amount
}
export function validBattleBudget(value:unknown,scenario?:BattleScenario):value is BattleBudget {
 const b=value as BattleBudget
 const pair=(v:Record<Side,number>|undefined,max:number)=>!!v&&Object.keys(v).length===2&&(['blue','red'] as const).every(s=>Number.isSafeInteger(v[s])&&v[s]>=0&&v[s]<=max)
 return !!b&&b.revision===1&&Object.keys(b).every(k=>['revision','used','legacy'].includes(k))&&pair(b.used,scenario?Math.max(scenario.reserves.blue,scenario.reserves.red):300)&&(!scenario||(b.used.blue<=scenario.reserves.blue&&b.used.red<=scenario.reserves.red&&!b.legacy))&&(!b.legacy||Number.isFinite(b.legacy.atSeconds)&&b.legacy.atSeconds>=0&&pair(b.legacy.estimatedUsed,1000000))
}
