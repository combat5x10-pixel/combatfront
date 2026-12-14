/** One worker of scripts/doctrine-bench.mjs: plays the AI-vs-AI battles of the
 * task list given in argv[2] (JSON file) headlessly and prints a JSON array.
 * Deterministic: the result depends only on map, seed and both controllers. */
import {readFileSync} from 'node:fs'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import {createMatchConfig} from '../src/core/match'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'
import {FINALE_RULES} from '../src/core/mechanics/mechanic1/finale'
import {TEMPO_RULES} from '../src/core/mechanics/mechanic1/tempo'
import {DOCTRINE_ABLATION,DOCTRINE_RULES,type DoctrineId} from '../src/core/mechanics/mechanic1/doctrine'
// Bench-only ablation of doctrine principles (scripts/doctrine-bench.mjs --ablate).
for(const flag of (process.env.DOCTRINE_ABLATE??'').split(',').filter(Boolean))DOCTRINE_ABLATION.add(flag)
import type {FieldRulesMode} from '../src/core/types'
import type {GameState} from '../src/core/mechanics/mechanic1/game-types'
import type {MapId} from '../src/core/maps/types'
import type {Side} from '../src/core/types'
import type {TrainingDifficulty} from '../src/core/training'
import {packOrderJournal,sideTempo,unpackOrderJournal,type OrderJournalEntry} from '../src/game/orderJournal'

export interface BenchController {difficulty:TrainingDifficulty;tempoRules?:boolean;doctrineRules?:boolean;doctrine?:DoctrineId}
export interface BenchTask {id:string;map:MapId;seed:number;blue:BenchController;red:BenchController;maxSeconds:number;fieldRules?:FieldRulesMode}
export interface SideMetrics {
  orders:number;perMinute:number;peak10s:number;medianGapSeconds:number|null
  deploys:number;merges:number;reversed:number;tracked:number;destroyedEnRoute:number
}
export interface BenchResult {id:string;map:string;seed:number;winner:Side|'draw'|null;endReason:string|null;seconds:number;journalBytes:number;sides:Record<Side,SideMetrics>
  /** Doctrine intent per seat (doctrineRules controllers only). */
  intent?:Partial<Record<Side,{doctrine:string;phases:Array<{t:number;phase:string}>;reserve:number}>>}

const DT=.05
const key=(x:number,y:number)=>`${Math.round(x)},${Math.round(y)}`
function occupied(g:GameState,side:Side):Set<string> {
  const cells=new Set<string>()
  for(const b of side==='red'?g.redBases:g.blueBases)cells.add(key(b.x,b.y))
  for(const p of g.outposts)if(p.side===side&&p.troops>0)cells.add(key(p.x,p.y))
  for(const c of g.columns)if(c.side===side&&!c.arrived)cells.add(key(c.tx,c.ty))
  return cells
}
const holds=(g:GameState,side:Side,x:number,y:number)=>(side==='red'?g.redBases:g.blueBases).some(b=>b.x===Math.round(x)&&b.y===Math.round(y))
  ||g.outposts.some(p=>p.side===side&&p.troops>0&&p.x===Math.round(x)&&p.y===Math.round(y))

export function playBenchBattle(task:BenchTask):BenchResult {
  const g=initGameState('blue',{match:{...createMatchConfig(task.map,'blue',task.seed),battleLimits:1,...(task.fieldRules?{fieldRules:task.fieldRules}:{})}})
  const create=(c:BenchController)=>createBotCtx(c.difficulty,{defenseRules:2,finaleRules:FINALE_RULES,...(c.tempoRules?{tempoRules:TEMPO_RULES}:{}),...(c.doctrineRules?{doctrineRules:DOCTRINE_RULES,...(c.doctrine?{doctrineId:c.doctrine}:{})}:{})})
  const bots={blue:create(task.blue),red:create(task.red)}
  const journal:OrderJournalEntry[]=[]
  const deployMeta:Array<{side:Side;from:string;to:string;at:number;merge:boolean}>=[]
  const tracked=new Map<string,{side:Side;x:number;y:number;troops:number}>()
  const empty={blue:{merges:0,reversed:0,tracked:0,destroyed:0},red:{merges:0,reversed:0,tracked:0,destroyed:0}}
  const limit=Math.round(task.maxSeconds/DT)
  for(let tick=0;tick<limit&&g.phase==='playing';tick++){
    updateGameState(g,DT)
    // A tracked column that vanished without leaving an own post at its last
    // position was destroyed on the way.
    const alive=new Set(g.columns.map(c=>c.id))
    for(const [id,c] of tracked){
      const col=g.columns.find(p=>p.id===id)
      if(col&&!col.arrived){c.x=col.x;c.y=col.y;c.troops=col.troops;continue}
      if(!alive.has(id)||col?.arrived){
        if(!holds(g,c.side,c.x,c.y))empty[c.side].destroyed++
        tracked.delete(id)
      }
    }
    for(const side of ['blue','red'] as const){
      if(g.phase!=='playing')break
      const before=occupied(g,side),known=new Set(g.columns.map(c=>c.id))
      const actions=updateBot(g,bots[side],{side})
      for(const a of actions){
        const p=a.payload as Record<string,number>
        const from=Number.isFinite(p.fromX)?{col:Math.round(p.fromX),row:Math.round(p.fromY)}:undefined
        journal.push({tick:g.tick,seconds:g.time,side,action:a.type==='deploy'||a.type==='artillery'||a.type==='art_move'?a.type:'unknown',
          ...(from?{from}:{}),to:{col:Math.round(p.toX),row:Math.round(p.toY)},...(Number.isFinite(p.percentage)?{percentage:p.percentage}:{}),accepted:true})
        if(a.type!=='deploy')continue
        const merge=before.has(key(p.toX,p.toY))
        if(merge)empty[side].merges++
        const fromKey=key(p.fromX,p.fromY),toKey=key(p.toX,p.toY)
        // Reversed: sent back to where it came from within 10 s.
        if(deployMeta.some(d=>d.side===side&&d.to===fromKey&&d.from===toKey&&g.time-d.at<=10))empty[side].reversed++
        deployMeta.push({side,from:fromKey,to:toKey,at:g.time,merge})
      }
      for(const c of g.columns)if(c.side===side&&!known.has(c.id)&&!c.arrived){tracked.set(c.id,{side,x:c.x,y:c.y,troops:c.troops});empty[side].tracked++}
    }
  }
  // The packed journal is what a report stores; check it round-trips.
  const packed=packOrderJournal(journal,{complete:true}),entries=unpackOrderJournal(packed)
  if(!entries||entries.length!==journal.length)throw new Error('journal round-trip failed')
  const sides={} as Record<Side,SideMetrics>
  for(const side of ['blue','red'] as const){
    const t=sideTempo(entries,side,g.time)
    sides[side]={orders:t.orders,perMinute:t.perMinute,peak10s:t.peak10s,medianGapSeconds:t.medianGapSeconds,
      deploys:entries.filter(e=>e.side===side&&e.action==='deploy').length,merges:empty[side].merges,reversed:empty[side].reversed,tracked:empty[side].tracked,destroyedEnRoute:empty[side].destroyed}
  }
  const intent:BenchResult['intent']={}
  for(const side of ['blue','red'] as const){const d=bots[side].doctrine;if(d)intent[side]={doctrine:d.id,phases:d.intent.phases.map(p=>({t:p.t,phase:p.phase})),reserve:d.intent.reserve?.length??0}}
  return {id:task.id,map:task.map,seed:task.seed,winner:g.phase==='playing'?null:g.winner??'draw',endReason:g.endReason??null,seconds:Math.round(g.time*10)/10,journalBytes:JSON.stringify(packed).length,sides,...(Object.keys(intent).length?{intent}:{})}
}

if(process.argv[2]){
  const tasks=JSON.parse(readFileSync(process.argv[2],'utf8')) as BenchTask[]
  const out:BenchResult[]=[]
  for(const task of tasks)out.push(playBenchBattle(task))
  process.stdout.write(JSON.stringify(out))
}
