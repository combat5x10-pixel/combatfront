import type {GridCell,Side} from '../../core/types'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {BattleGesture} from '../../core/battleGesture'
import {resolveCapturedSource} from '../../core/battleGesture'
import {handleCapturedDrag,handleTap} from '../../core/mechanics/mechanic1/input'
import {experimental,knownForce} from '../../core/mechanics/mechanic1/terrain-experiment'
import {isArtilleryMoveCell,moveArtillery,canSideObserveCell} from '../../core/mechanics/mechanic1/update'
import type {BrigadeCommand} from './model'

/** Enlarged hit targets capture a drag's SOURCE, never replace a tap's destination.
 * Preview rules on a copy; only the authoritative command mutates the battle. */
export function battalionPointerCommand(game:GameState,side:Side,sector:number,gesture:BattleGesture|null,target:GridCell|null,moved:boolean,percent:number):BrigadeCommand|null{
 if(!target)return null
 const preview=structuredClone(game);preview.mySide=side;preview.troopPercent=percent
 const source=gesture?resolveCapturedSource(game,gesture.source):null
 const enemyAtTarget=battalionVisibleTarget(game,side,target)
 if(moved&&gesture?.source.kind==='artillery'&&gesture.source.side===side&&source&&isArtilleryMoveCell(side,target.col,target.row,game.match.mapId,game.match.artilleryMobility??0)&&!enemyAtTarget){
  return moveArtillery(preview,side,target.col,target.row)?{type:'artillery',sector,to:target}:null
 }
 const action=moved?(gesture?handleCapturedDrag(preview,gesture.source,target):null):handleTap(preview,target)
 game.selectedBaseId=preview.selectedBaseId;game.lastTap=preview.lastTap
 if(game.fieldIntel&&preview.fieldIntel)game.fieldIntel.selectedId=preview.fieldIntel.selectedId
 if(!action)return null
 if(action.type==='deploy'&&source)return {type:'deploy',sector,from:source,to:target,percent}
 if(action.type==='art_move'||action.type==='artillery')return {type:action.type==='art_move'?'artillery':'fire',sector,to:target}
 return null
}

/** Match the rendered contact picture, not merely visibility of its terrain cell. */
export function battalionVisibleTarget(game:GameState,side:Side,target:GridCell):boolean{
 const enemy=side==='blue'?'red':'blue'
 return [...(enemy==='red'?game.redBases:game.blueBases),...game.outposts,...game.columns.filter(c=>!c.arrived)].some(p=>p.side===enemy&&p.troops>0&&Math.round(p.x)===target.col&&Math.round(p.y)===target.row&&(experimental(game)?knownForce(game,side,p):canSideObserveCell(game,side,target.col,target.row)))
}

/** Failed selection/deployment is not an artillery relocation attempt. */
export function battalionRelocationIntent(game:GameState,side:Side,gesture:BattleGesture|null,target:GridCell|null,moved:boolean):boolean{
 if(!target||!isArtilleryMoveCell(side,target.col,target.row,game.match.mapId,game.match.artilleryMobility??0))return false
 const gun=side==='blue'?game.blueArt:game.redArt
 if(Math.hypot(gun.x-target.col,gun.y-target.row)<.1)return false
 if(moved)return gesture?.source.kind==='artillery'&&gesture.source.side===side&&!!resolveCapturedSource(game,gesture.source)&&!battalionVisibleTarget(game,side,target)
 return ![...(side==='blue'?game.blueBases:game.redBases),...game.outposts].some(p=>p.side===side&&p.troops>0&&p.x===target.col&&p.y===target.row)
}
