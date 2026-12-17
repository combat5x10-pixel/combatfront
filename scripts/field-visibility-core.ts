/** Measurement core of scripts/field-visibility-bench.mjs (worker:
 * scripts/field-visibility-runner.ts) and tests/field-visibility.test.ts: plays AI-vs-AI battles
 * (doctrine controllers, as in new training battles) and measures, once per
 * second and per side, what the commander's map shows of the enemy:
 *  - enemy posts / columns / troops (all, and within 2 cells of an own unit):
 *    fresh (drawn as units), stale (drawn as a last report), unseen;
 *  - own ready posts and columns linked to command;
 *  - every tick an enemy unit fires: was it shown fresh to the side it fires
 *    at, and if not, why (links/EW, concealment, other).
 * `fieldRevision` replays the field modes under an older rule revision.
 * Deterministic: depends only on map, seed, mode and controllers. */
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {createMatchConfig} from '../src/core/match'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {FINALE_RULES} from '../src/core/mechanics/mechanic1/finale'
import {TEMPO_RULES} from '../src/core/mechanics/mechanic1/tempo'
import {DOCTRINE_RULES} from '../src/core/mechanics/mechanic1/doctrine'
import {fieldForces,forceKey,knownForce,staleReportAge,withFieldObservation,type FieldForce} from '../src/core/mechanics/mechanic1/terrain-experiment'
import type {FieldRulesMode,Side} from '../src/core/types'
import type {GameState} from '../src/core/mechanics/mechanic1/game-types'
import type {MapId} from '../src/core/maps/types'

export interface VisibilityTask {id:string;map:MapId;seed:number;maxSeconds:number;fieldRules?:FieldRulesMode;fieldRevision?:1|2}
interface Counter {fresh:number;stale:number;unseen:number}
export interface SideVisibility {
  samples:number
  posts:Counter;columns:Counter;troops:Counter
  /** Enemy posts and columns within 2 cells of an own unit. */
  near:Counter
  ownPosts:number;ownLinked:number;contactPosts:number;contactLinked:number;ownColumns:number;columnsLinked:number
  /** Shooter-ticks: every tick an enemy unit fires, seen or not by this side at that tick. */
  shooterSeconds:number;shooterUnseen:number;shooterNotEvenStale:number
  causes:{links:number;concealment:number;other:number}
  /** Seconds the side was under ground fire with no enemy unit shown fresh. */
  blindUnderFire:number
  /** Fresh share of enemy troops per minute of battle. */
  perMinute:number[]
}
export interface VisibilityResult {id:string;map:string;seed:number;mode:string;winner:string|null;endReason:string|null;seconds:number;sides:Record<Side,SideVisibility>}

const DT=.05
const enemyOf=(s:Side):Side=>s==='blue'?'red':'blue'
const emptyCounter=():Counter=>({fresh:0,stale:0,unseen:0})
const emptySide=():SideVisibility=>({samples:0,posts:emptyCounter(),columns:emptyCounter(),troops:emptyCounter(),near:emptyCounter(),ownPosts:0,ownLinked:0,contactPosts:0,contactLinked:0,ownColumns:0,columnsLinked:0,
  shooterSeconds:0,shooterUnseen:0,shooterNotEvenStale:0,causes:{links:0,concealment:0,other:0},blindUnderFire:0,perMinute:[]})
const variant=(g:GameState,fieldRules:FieldRulesMode|undefined):GameState=>({...g,match:{...g.match,...(fieldRules?{fieldRules}:{fieldRules:undefined})}})

/** Drawn as a last report on the commander's map (render.ts drawStaleReports). */
function stale(g:GameState,side:Side,f:FieldForce):boolean{
  return staleReportAge(g,side,forceKey(f))!==undefined
}

export function playVisibilityBattle(task:VisibilityTask):VisibilityResult{
  const g=initGameState('blue',{match:{...createMatchConfig(task.map,'blue',task.seed),battleLimits:1,...(task.fieldRules?{fieldRules:task.fieldRules}:{})}})
  if(g.fieldWorks&&task.fieldRevision)g.fieldWorks.revision=task.fieldRevision
  const bot=()=>createBotCtx('exam',{defenseRules:2,finaleRules:FINALE_RULES,tempoRules:TEMPO_RULES,doctrineRules:DOCTRINE_RULES})
  const bots={blue:bot(),red:bot()}
  const sides={blue:emptySide(),red:emptySide()}
  const minute={blue:{fresh:0,all:0},red:{fresh:0,all:0}}
  const underFire={blue:false,red:false}
  const limit=Math.round(task.maxSeconds/DT)
  for(let tick=0;tick<limit&&g.phase==='playing';tick++){
    updateGameState(g,DT)
    // markFiring sets the signature to time+3 in the tick the unit fires.
    const fired=(g.fieldIntel?.signatures??[]).filter(sig=>!sig.reason&&Math.abs(sig.until-(g.time+3))<1e-6)
    if(fired.length)withFieldObservation(g,()=>{for(const sig of fired){
      const f=fieldForces(g).find(x=>forceKey(x)===sig.key)
      if(!f||'lastRegen' in f||'hp' in f)continue
      const side=enemyOf(f.side),m=sides[side]
      underFire[side]=true
      m.shooterSeconds++
      if(knownForce(g,side,f))continue
      m.shooterUnseen++
      if(!stale(g,side,f))m.shooterNotEvenStale++
      if(task.fieldRules==='entrench-links'&&knownForce(variant(g,'entrench'),side,f))m.causes.links++
      else if(task.fieldRules&&knownForce(variant(g,undefined),side,f))m.causes.concealment++
      else m.causes.other++
    }})
    if(tick%20===19)withFieldObservation(g,()=>{
      for(const side of ['blue','red'] as const){
        const m=sides[side],foe=enemyOf(side)
        m.samples++
        const enemies=fieldForces(g).filter(f=>f.side===foe&&('buildTimer' in f||'pathIndex' in f))
        let freshAny=false
        for(const f of enemies){
          const kind='buildTimer' in f?'posts':'columns',troops=(f as {troops:number}).troops
          const state=knownForce(g,side,f)?'fresh':stale(g,side,f)?'stale':'unseen'
          if(state==='fresh')freshAny=true
          m[kind][state]++;m.troops[state]+=troops
          if(fieldForces(g).some(o=>o.side===side&&Math.max(Math.abs(o.x-f.x),Math.abs(o.y-f.y))<=2))m.near[state]++
          minute[side].all+=troops;if(state==='fresh')minute[side].fresh+=troops
        }
        const own=g.outposts.filter(p=>p.side===side&&p.ready&&p.troops>0)
        m.ownPosts+=own.length;m.ownLinked+=own.filter(p=>p.connected).length
        const contact=own.filter(p=>enemies.some(e=>Math.max(Math.abs(e.x-p.x),Math.abs(e.y-p.y))<=3))
        m.contactPosts+=contact.length;m.contactLinked+=contact.filter(p=>p.connected).length
        const columns=g.columns.filter(c=>c.side===side&&!c.arrived&&c.troops>0)
        m.ownColumns+=columns.length;m.columnsLinked+=columns.filter(c=>c.connected).length
        if(underFire[side]&&!freshAny)m.blindUnderFire++
        underFire[side]=false
      }
    })
    if(tick%1200===1199)for(const side of ['blue','red'] as const){
      sides[side].perMinute.push(Math.round(100*minute[side].fresh/Math.max(1,minute[side].all))/100);minute[side]={fresh:0,all:0}
    }
    for(const side of ['blue','red'] as const){if(g.phase!=='playing')break;updateBot(g,bots[side],{side})}
  }
  return {id:task.id,map:task.map,seed:task.seed,mode:task.fieldRules??'classic',winner:g.phase==='playing'?null:g.winner??'draw',endReason:g.endReason??null,seconds:Math.round(g.time),sides}
}

