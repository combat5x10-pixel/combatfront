import { knownForce,withFieldObservation } from '../../core/mechanics/mechanic1/terrain-experiment'
import type { Side } from '../../core/types'
import type { GameState } from '../../core/mechanics/mechanic1/game-types'

/** Intelligence dots show physical positions; they are not reserve groups. */
export function frontContacts(game:GameState,side:Side){
  return withFieldObservation(game,()=>[...game.blueBases,...game.redBases,...game.outposts,...game.columns]
    .filter(p=>p.troops>0&&(p.side===side||knownForce(game,side,p)))
    .map(p=>({id:p.id,x:p.x,y:p.y,friendly:p.side===side})))
}
