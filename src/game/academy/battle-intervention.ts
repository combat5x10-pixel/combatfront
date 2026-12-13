import type {TournamentBout} from './benchmarks'

/** The radio alters the conditions for both opponents once the controller has
 * consumed it. A received but unapplied message is not an executed intervention. */
export function battleHasHumanIntervention(bout:Pick<TournamentBout,'liveOrders'>):boolean {
 return !!bout.liveOrders?.some(order=>order.appliedTick!==undefined)
}
export function battleInterventionSummary(bout:Pick<TournamentBout,'liveOrders'>){
 const applied=bout.liveOrders?.filter(order=>order.appliedTick!==undefined)??[]
 return {orders:applied.length,commanders:[...new Set(applied.map(order=>order.commander))]}
}
