import {staffTacticPlan} from '../../../shared/staff-tactics.mjs'
import {updateBot,type BotControl,type BotCtx} from '../../core/mechanics/mechanic1/bot'
import type {GameState} from '../../core/mechanics/mechanic1/game-types'
import type {Side} from '../../core/types'
import {knownForce} from '../../core/mechanics/mechanic1/terrain-experiment'
import {enemyDecisionSeconds} from '../../core/enemy-ai'
/** The brigade staff's deterministic planner, restricted to one ordinary sector.
 * No brigade reserves, extra guns, hidden observations or remote advice. */
export interface DuelBrigadierMemory {revision?:1;nextDecision?:number;plan?:import('../../core/enemy-ai').EnemyAdvice;decisions?:number}
export function updateDuelBrigadier(game:GameState,bot:BotCtx,side:Side,memory:DuelBrigadierMemory,control:BotControl={}){
 const enemy=side==='blue'?'red':'blue',gun=side==='blue'?game.blueArt:game.redArt
 if(game.time>=(memory.nextDecision??0)){
  const visible=[...game.outposts,...game.columns,...(enemy==='blue'?game.blueBases:game.redBases)].filter(p=>p.side===enemy&&p.troops>0&&knownForce(game,side,p))
  const danger=visible.some(p=>Math.hypot(p.x-gun.x,p.y-gun.y)<4)?8:0
  const candidates=[1,4,8].flatMap(axis=>{const pressure=visible.filter(p=>Math.abs(p.x-axis)<2).reduce((n,p)=>n+p.troops,0);return [{posture:'attack',axis,depth:16,score:45-pressure*.7},{posture:'probe',axis,depth:10,score:25-pressure*.2},{posture:'hold',axis,depth:5,score:danger?75:0}]})
  const selected=staffTacticPlan({seconds:game.time,sectors:[{district:0,danger,candidates}]},memory.plan?{0:memory.plan}:{}).plans[0]
  if(selected)memory.plan=selected
  memory.revision=1;memory.decisions=(memory.decisions??0)+1;memory.nextDecision=game.time+Math.max(1,enemyDecisionSeconds(bot.tuning!,true))
 }
 const p=memory.plan
 // The staff axis is an approach waypoint, not the victory objective. Once our
 // troops enter the enemy rear, let the local controller search and engage the
 // observed gun. Never read the opponent's hidden position or invent a result.
 const inEnemyRear=game.outposts.some(unit=>unit.side===side&&unit.ready&&unit.troops>=1&&(side==='red'?unit.y:19-unit.y)>=14)
 const staff:BotControl=p?{...(p.posture!=='attack'||!inEnemyRear?{objective:{x:p.axis,y:side==='red'?p.depth:19-p.depth}}:{}),holdPosition:p.posture==='hold'}:{}
 // Explicit radio instructions take precedence over a generated staff posture.
 if(control.tuning||control.objective||control.holdPosition)delete staff.objective
 return updateBot(game,bot,{...staff,...control,...(control.tuning?{holdPosition:!!control.holdPosition}:{}),side})
}
