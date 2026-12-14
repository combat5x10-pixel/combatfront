/** Complete order journal of one battle (both sides), packed into parallel
 * integer arrays. Unlike `battleEvents` in a report (the last 500 recorder
 * events of every kind) it keeps every command and refused command from the
 * start of the recording, so tempo, empty orders and reviews can be measured
 * over the whole battle. Saved reports without a journal stay as they are.
 *
 * Packing (revision 1), entry i:
 *  - dt[i]  tick minus previous entry's tick (first: absolute tick)
 *  - ms[i]  battle milliseconds minus previous entry's (first: absolute)
 *  - k[i]   side*8 + action*2 + accepted; side 0 blue, 1 red;
 *           action 0 unknown, 1 deploy, 2 artillery, 3 art_move
 *  - f[i], to[i]  cell = row*cols + col, -1 when absent or off-grid
 *  - p[i]   deploy percentage, -1 when absent */
import type {Side} from '@core/types'
import type {ReplayEvent,ReplayRecording} from '../types'

export const ORDER_JOURNAL_REVISION = 1 as const
export const ORDER_JOURNAL_COLS = 10
const ROWS = 64
/** Far above any real battle (several orders per second for hours). */
export const ORDER_JOURNAL_MAX = 200_000
export const ORDER_WINDOW_SECONDS = 10

export interface JournalCoverage {complete:boolean;fromSeconds?:number;untilSeconds?:number}
export type JournalAction = 'deploy'|'artillery'|'art_move'|'unknown'
export interface OrderJournalEntry {
  tick:number
  seconds:number
  side:Side
  action:JournalAction
  from?:{col:number;row:number}
  to?:{col:number;row:number}
  percentage?:number
  accepted:boolean
}
export interface PackedOrderJournal {
  revision:1
  cols:number
  count:number
  /** False when the recording began after the battle started (`fromSeconds`)
   * or stopped before its end (`untilSeconds`). */
  complete:boolean
  fromSeconds?:number
  untilSeconds?:number
  dt:number[]
  ms:number[]
  k:number[]
  f:number[]
  to:number[]
  p:number[]
}

const ACTIONS:readonly JournalAction[] = ['unknown','deploy','artillery','art_move']
const cell = (c?:{col:number;row:number}):number =>
  c&&Number.isInteger(c.col)&&Number.isInteger(c.row)&&c.col>=0&&c.col<ORDER_JOURNAL_COLS&&c.row>=0&&c.row<ROWS ? c.row*ORDER_JOURNAL_COLS+c.col : -1
const uncell = (n:number,cols:number) => n>=0 ? {col:n%cols,row:Math.floor(n/cols)} : undefined

/** Command events of a recording, in recorder order. */
export function orderEntriesFromEvents(events:readonly ReplayEvent[]):OrderJournalEntry[] {
  return events.filter(e=>(e.type==='command'||e.type==='command-rejected')&&(e.side==='blue'||e.side==='red'))
    .map((e,index)=>({e,index}))
    .sort((a,b)=>a.e.tick-b.e.tick||(a.e.seq??0)-(b.e.seq??0)||a.index-b.index)
    .map(({e})=>({tick:e.tick,seconds:e.seconds,side:e.side!,action:ACTIONS.includes(e.action as JournalAction)?e.action as JournalAction:'unknown',
      ...(e.from?{from:{col:e.from.col,row:e.from.row}}:{}),...(e.to?{to:{col:e.to.col,row:e.to.row}}:{}),
      ...(typeof e.percentage==='number'&&Number.isFinite(e.percentage)?{percentage:e.percentage}:{}),
      accepted:e.type==='command'&&e.accepted!==false}))
}

export function packOrderJournal(entries:readonly OrderJournalEntry[],coverage:JournalCoverage={complete:true}):PackedOrderJournal {
  const out:PackedOrderJournal={revision:ORDER_JOURNAL_REVISION,cols:ORDER_JOURNAL_COLS,count:0,complete:coverage.complete,
    ...(!coverage.complete&&Number.isFinite(coverage.fromSeconds)?{fromSeconds:coverage.fromSeconds}:{}),
    ...(!coverage.complete&&Number.isFinite(coverage.untilSeconds)?{untilSeconds:coverage.untilSeconds}:{}),dt:[],ms:[],k:[],f:[],to:[],p:[]}
  let tick=0,ms=0
  for(const e of entries.slice(0,ORDER_JOURNAL_MAX)){
    const t=Math.round(e.tick),m=Math.round(e.seconds*1000)
    out.dt.push(t-tick);out.ms.push(m-ms);tick=t;ms=m
    out.k.push((e.side==='red'?8:0)+Math.max(0,ACTIONS.indexOf(e.action))*2+(e.accepted?1:0))
    out.f.push(cell(e.from));out.to.push(cell(e.to))
    out.p.push(typeof e.percentage==='number'&&Number.isFinite(e.percentage)&&e.percentage>=0?Math.round(e.percentage*100)/100:-1)
  }
  out.count=out.k.length
  return out
}

/** Exact inverse of `packOrderJournal`; null for anything that is not a valid journal. */
export function unpackOrderJournal(value:unknown):OrderJournalEntry[]|null {
  if(!orderJournalShapeValid(value))return null
  const j=value as PackedOrderJournal,entries:OrderJournalEntry[]=[]
  let tick=0,ms=0
  for(let i=0;i<j.count;i++){
    tick+=j.dt[i];ms+=j.ms[i]
    const k=j.k[i],from=uncell(j.f[i],j.cols),to=uncell(j.to[i],j.cols)
    entries.push({tick,seconds:ms/1000,side:k>=8?'red':'blue',action:ACTIONS[(k>>1)&3],...(from?{from}:{}),...(to?{to}:{}),...(j.p[i]>=0?{percentage:j.p[i]}:{}),accepted:(k&1)===1})
  }
  return entries
}

export function orderJournalShapeValid(value:unknown):boolean {
  if(!value||typeof value!=='object')return false
  const j=value as Partial<PackedOrderJournal>
  if(j.revision!==ORDER_JOURNAL_REVISION||!Number.isInteger(j.cols)||j.cols!<1||typeof j.complete!=='boolean'||!Number.isSafeInteger(j.count)||j.count!<0||j.count!>ORDER_JOURNAL_MAX)return false
  return (['dt','ms','k','f','to','p'] as const).every(key=>Array.isArray(j[key])&&j[key]!.length===j.count&&j[key]!.every(n=>typeof n==='number'&&Number.isFinite(n)))
    &&j.k!.every(n=>Number.isInteger(n)&&n>=0&&n<16)
}

export function buildOrderJournal(events:readonly ReplayEvent[],coverage:JournalCoverage):PackedOrderJournal {
  return packOrderJournal(orderEntriesFromEvents(events),coverage)
}

/** Journal of a replay recording; the coverage comes from its own frames. */
export function recordingOrderJournal(recording:Pick<ReplayRecording,'frames'|'events'|'recoveredFromSeconds'>):PackedOrderJournal {
  const start=recording.frames[0]?.seconds??0,late=start>.1,recovered=Number.isFinite(recording.recoveredFromSeconds)
  return buildOrderJournal(recording.events??[],{complete:!late&&!recovered,...(late?{fromSeconds:start}:{}),...(recovered?{untilSeconds:recording.recoveredFromSeconds}:{})})
}

export interface SideTempo {
  orders:number
  accepted:number
  rejected:number
  perMinute:number
  /** Most orders (accepted and refused) in any 10 s window. */
  peak10s:number
  medianGapSeconds:number|null
}
/** Tempo of one side over `durationSeconds` (all orders, refused included). */
export function sideTempo(entries:readonly OrderJournalEntry[],side:Side,durationSeconds:number):SideTempo {
  const own=entries.filter(e=>e.side===side),times=own.map(e=>e.seconds).sort((a,b)=>a-b)
  let peak=0
  for(let i=0,start=0;i<times.length;i++){while(times[i]-times[start]>=ORDER_WINDOW_SECONDS-1e-9)start++;peak=Math.max(peak,i-start+1)}
  const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
  return {orders:own.length,accepted:own.filter(e=>e.accepted).length,rejected:own.filter(e=>!e.accepted).length,
    perMinute:durationSeconds>0?own.length/durationSeconds*60:0,peak10s:peak,medianGapSeconds:gaps.length?gaps[Math.floor(gaps.length/2)]:null}
}
