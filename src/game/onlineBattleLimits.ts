import type {GameState,Side} from '../core/mechanics/mechanic1/game-types'
import {hydrateGameSnapshot} from '../core/mechanics/mechanic1/snapshot'
import {enableTrainingLimits} from '../core/mechanics/mechanic1/battle-limits'

/** Firebase's original checkpoint schema carries live troops and cumulative
 * losses, which conserve the entire supply history. Restore the finite budget
 * from those counters without changing the immutable room config or refilling
 * on reconnect. A forward checkpoint cannot refund already observed supply. */
export function hydrateOnlineBattleSnapshot(target:GameState,value:unknown,side:Side):boolean{
 const previous={tick:target.tick,seed:target.match.seed,mapId:target.match.mapId,used:target.battleBudget?.used}
 if(!hydrateGameSnapshot(target,value,side))return false
 enableTrainingLimits(target)
 if(previous.used&&target.tick>=previous.tick&&target.match.seed===previous.seed&&target.match.mapId===previous.mapId){
  for(const s of ['blue','red'] as const)target.battleBudget!.used[s]=Math.max(target.battleBudget!.used[s],previous.used[s])
 }
 return true
}
