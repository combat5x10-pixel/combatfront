import {getTraversalInfoForMap} from './terrain'
import {deterministicHash} from '../deterministic'
import type {BattleScenario} from '../scenario'
import type {MapDefinition} from './types'

export interface MapPlayabilityIssue {kind:'blocked-start'|'disconnected'|'objective-approach';label:string;cells:number[]}
/** Advisory: never changes the photo, placement, rules or permission to accept it. */
export function assessWorkshopPlayability(map:MapDefinition,options:{seed?:number;scenario?:BattleScenario}={}) {
  const issues:MapPlayabilityIssue[]=[]
  const {cols,rows}=map
  const blockedCells=map.cells.flatMap((c,i)=>!c.layers.passable?[i]:[])
  const bases={blue:[(rows-3)*cols+4,(rows-3)*cols+5,(rows-3)*cols+6,(rows-4)*cols+5],red:[2*cols+4,2*cols+5,2*cols+6,3*cols+5]}
  const starts=options.scenario?{
    blue:options.scenario.placements.filter(p=>p.side==='blue').map(p=>p.cell),
    red:options.scenario.placements.filter(p=>p.side==='red').map(p=>p.cell),
  }:bases
  for(const side of ['blue','red'] as const){
    const name=side==='blue'?'синих':'красных'
    const bad=starts[side].filter(i=>!map.cells[i]?.layers.passable)
    if(bad.length)issues.push({kind:'blocked-start',label:'Наземный старт '+name+' на непроходимой местности',cells:bad})
    // Reserves still arrive at the game's fixed bases, including in authored scenarios.
    if(options.scenario?.reserves[side]){
      const badBases=bases[side].filter(i=>!map.cells[i]?.layers.passable && !bad.includes(i))
      if(badBases.length)issues.push({kind:'blocked-start',label:'Базы пополнения '+name+' на непроходимой местности',cells:badBases})
    }
    const row=side==='blue'?rows-1:0
    const arts=options.seed===undefined?Array.from({length:cols},(_,x)=>row*cols+x):[row*cols+deterministicHash(options.seed,side+'-art')%cols]
    const badArt=arts.filter(i=>!map.cells[i]?.layers.passable)
    if(badArt.length)issues.push({kind:'blocked-start',label:(options.seed===undefined?'Возможный старт артиллерии ':'Артиллерия ')+name+' на непроходимой местности',cells:badArt})
  }
  const reachCache=new Map<number,Set<number>>()
  function reached(start:number){
    const cached=reachCache.get(start);if(cached)return cached
    const seen=new Set<number>();reachCache.set(start,seen)
    if(!map.cells[start]?.layers.passable)return seen
    const queue=[start];seen.add(start)
    for(let q=0;q<queue.length;q++){
      const i=queue[q],a={col:i%cols,row:Math.floor(i/cols)}
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const b={col:a.col+dx,row:a.row+dy},j=b.row*cols+b.col
        if((!dx&&!dy)||b.col<0||b.col>=cols||b.row<0||b.row>=rows||seen.has(j))continue
        if(getTraversalInfoForMap(map,a,b).passable){seen.add(j);queue.push(j)}
      }
    }
    return seen
  }
  if(starts.blue.length&&starts.red.length){
    for(const side of ['blue','red'] as const){
      const targets=starts[side==='blue'?'red':'blue']
      const isolated=starts[side].filter(i=>{if(!map.cells[i]?.layers.passable)return false;const area=reached(i);return !targets.some(j=>area.has(j))})
      if(isolated.length)issues.push({kind:'disconnected',label:'Нет наземного пути от стартов '+(side==='blue'?'синих':'красных')+' к стартам противника',cells:isolated})
    }
  }
  if(!options.scenario||options.scenario.objective==='capture'){
    for(const side of ['blue','red'] as const){
      const origins=[...starts[side],...(options.scenario?.reserves[side]?bases[side]:[])]
      if(!origins.length)continue
      const row=side==='blue'?0:rows-1,enemy=side==='blue'?'red':'blue'
      const targets=options.seed===undefined?Array.from({length:cols},(_,x)=>row*cols+x):[row*cols+deterministicHash(options.seed,enemy+'-art')%cols]
      const ground=new Set(origins.flatMap(i=>[...reached(i)]))
      const inaccessible=targets.filter(i=>map.cells[i]?.layers.passable&&![...ground].some(j=>Math.max(Math.abs(j%cols-i%cols),Math.abs(Math.floor(j/cols)-row))<=1))
      if(inaccessible.length)issues.push({kind:'objective-approach',label:(options.seed===undefined?'Возможные позиции':'Позиция')+' вражеского орудия без наземного подхода от стартов '+(side==='blue'?'синих':'красных')+'; условия огневого поражения здесь не оцениваются',cells:inaccessible})
    }
  }
  return {issues,blockedCells}
}
