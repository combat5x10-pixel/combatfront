import type {TournamentBoutCheckpoint} from '../src/game/academy/benchmarks'
import type {Side} from '../src/core/types'
import {controllerSupervision} from '../src/game/academy/controller-supervision'

/** Account-owner maintenance diagnostics, never a competitive player's view.
 * Keep the live field inspectable even after replay frames move to the archive.
 * This is a bounded read of the saved checkpoint; it cannot advance a match. */
export function championshipCheckpointDiagnostics(checkpoint?:TournamentBoutCheckpoint){
 if(!checkpoint)return null
 const game=checkpoint.game
 const side=(color:Side)=>{
  const bases=color==='blue'?game.blueBases:game.redBases,gun=color==='blue'?game.blueArt:game.redArt,bot=checkpoint.bots[color]
  const positions=[...bases.map(p=>({kind:'base' as const,...p})),...game.outposts.filter(p=>p.side===color).map(p=>({kind:'outpost' as const,...p}))].filter(p=>p.troops>0)
  const columns=game.columns.filter(p=>p.side===color&&!p.arrived&&p.troops>0)
  return {commander:checkpoint.fixture[color],
   positions:positions.slice(0,200).map(p=>({id:p.id,kind:p.kind,x:p.x,y:p.y,troops:p.troops,withdrawalLocked:p.withdrawalLocked,...('ready' in p?{ready:p.ready,connected:p.connected}: {})})),
   positionsOmitted:Math.max(0,positions.length-200),
   columns:columns.slice(0,200).map(p=>({id:p.id,x:p.x,y:p.y,toX:p.tx,toY:p.ty,troops:p.troops,connected:p.connected,pathIndex:p.pathIndex,pathLength:p.path.length,engagement:p.engagement?{...p.engagement}:null})),
   columnsOmitted:Math.max(0,columns.length-200),
   artillery:{x:gun.x,y:gun.y,hp:gun.hp,moving:gun.moving,targetX:gun.targetX,targetY:gun.targetY,suppressed:gun.suppressed,redeployTimer:gun.redeployTimer},
   controller:{lastDecisionCheckAt:bot.lastAction,lastAdvanceAt:bot.lastAdvance,lastStrategyAt:bot.lastStrategy,ordersIssued:checkpoint.actions[color],reliefSources:bot.artillery.reliefSources.length,objectiveSearchCells:bot.objectiveSearch?.length??0,supervision:controllerSupervision(bot,game.time)},
  }
 }
 return {scope:'account_owner_match_observer' as const,tick:checkpoint.ticks,seconds:game.time,phase:game.phase,blue:side('blue'),red:side('red')}
}
