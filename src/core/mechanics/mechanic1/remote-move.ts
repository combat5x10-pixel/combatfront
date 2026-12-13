import type {GameMove} from '../../types'
import type {GameState} from './game-types'
import type {Posture} from './terrain-experiment'
import {applyOpponentDeploy,applyOpponentFire,applyOpponentArtMove,resolveArtilleryTargetType,deployTroops,fireArtillery,moveArtillery} from './update'

/** The guest-command path used by the online host: entity ids derive from the
 * Firebase move key. Shared by the client host and the server re-simulation. */
export function applyRemoteMove(state:GameState,move:GameMove):boolean{
 const {type,payload,side}=move
 if(type==='deploy'){const p=payload as {fromX:number;fromY:number;toX:number;toY:number;percentage:number;posture?:Posture}
  return applyOpponentDeploy(state,side,p.fromX,p.fromY,p.toX,p.toY,p.percentage,move.id?`${move.id}:column`:undefined,p.posture)}
 if(type==='artillery'){const p=payload as {fromX:number;fromY:number;toX:number;toY:number}
  return applyOpponentFire(state,side,p.fromX,p.fromY,p.toX,p.toY,resolveArtilleryTargetType(state,side,p.toX,p.toY),move.id?`${move.id}:projectile`:undefined)}
 if(type==='art_move'){const p=payload as {toX:number;toY:number};return applyOpponentArtMove(state,side,p.toX,p.toY)}
 return false
}

/** The host's own input path (handleDrag/handleCapturedDrag/handleTap) without
 * presentation: the same engine calls with locally allocated entity ids. */
export function applyHostOrder(state:GameState,move:GameMove):boolean{
 const {type,payload,side}=move
 if(type==='deploy'){const p=payload as {fromX:number;fromY:number;toX:number;toY:number;percentage:number}
  return !!deployTroops(state,p.fromX,p.fromY,p.toX,p.toY,side,p.percentage)}
 if(type==='artillery'){const p=payload as {toX:number;toY:number};return fireArtillery(state,side,p.toX,p.toY)}
 if(type==='art_move'){const p=payload as {toX:number;toY:number};return moveArtillery(state,side,p.toX,p.toY)}
 return false
}
