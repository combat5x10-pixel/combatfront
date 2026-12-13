import {CONFIRMED_BATTLE_VERDICTS_ONLY} from '../shared/battle-verdict-policy.mjs'

type Db={prepare(q:string):{bind(...v:unknown[]):{first():Promise<any>;all():Promise<{results?:any[]}>;run():Promise<{meta?:{changes?:number}}>}};batch(s:unknown[]):Promise<unknown[]>}

/** Deadline and lease maintenance; cheap, run before every advance and report. */
export async function sweepBattleVerdicts(db:Db,now:number):Promise<void>{
 await db.batch([
  db.prepare("UPDATE battle_verdicts SET status='failed',detail='deadline',finished_at=?,checkpoint=NULL,lease_until=0,lease_token='' WHERE status IN ('queued','running') AND deadline_at<=?").bind(now,now),
  db.prepare("UPDATE battle_verdicts SET status='queued',lease_until=0,lease_token='' WHERE status='running' AND lease_until<=?").bind(now),
 ])
}

/** Owner report: daily volume, confirmed/disputed/failed shares, measured limits and cost. */
export async function readBattleVerdictReport(db:Db,now:number,days=7){
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='battle_verdicts'").bind().first()
 if(!exists)return {initialized:false}
 await sweepBattleVerdicts(db,now)
 const since=now-days*86400_000
 const daily=((await db.prepare(`SELECT CAST(queued_at/86400000 AS INTEGER) AS day,COUNT(*) AS battles,SUM(status='confirmed') AS confirmed,SUM(status='disputed') AS disputed,SUM(status='failed') AS failed,
  SUM(status IN ('queued','running')) AS pending FROM battle_verdicts WHERE queued_at>=? GROUP BY day ORDER BY day`).bind(since).all()).results??[]).map(r=>{
  const done=Number(r.confirmed)+Number(r.disputed)+Number(r.failed),pct=(n:number)=>done?Math.round(1000*n/done)/10:null
  return {date:new Date(Number(r.day)*86400_000).toISOString().slice(0,10),battles:Number(r.battles),pending:Number(r.pending),confirmed:Number(r.confirmed),disputed:Number(r.disputed),failed:Number(r.failed),
   confirmedPct:pct(Number(r.confirmed)),disputedPct:pct(Number(r.disputed)),failedPct:pct(Number(r.failed))}
 })
 const rows=(await db.prepare(`SELECT blue_orders,red_orders,end_tick,steps,compute_ms,portions,status,detail,host_hash_match FROM battle_verdicts WHERE queued_at>=? AND status IN ('confirmed','disputed','failed')`).bind(since).all()).results??[]
 const q=(values:number[],p:number)=>{if(!values.length)return null;const s=[...values].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.floor(p*(s.length-1)+.5))]}
 const orders=rows.flatMap(r=>[Number(r.blue_orders),Number(r.red_orders)]),ticks=rows.map(r=>Number(r.end_tick)).filter(Number.isFinite)
 const details:Record<string,number>={};for(const r of rows)if(r.status!=='confirmed')details[`${r.status}:${r.detail}`]=(details[`${r.status}:${r.detail}`]??0)+1
 const failures=((await db.prepare("SELECT room_code,detail,finished_at FROM battle_verdicts WHERE status='failed' AND queued_at>=? ORDER BY finished_at DESC LIMIT 20").bind(since).all()).results??[])
  .map(r=>({code:r.room_code,detail:r.detail,finishedAt:r.finished_at}))
 const disputedShare=rows.length?rows.filter(r=>r.status==='disputed').length/rows.length:0
 return {initialized:true,confirmedOnly:CONFIRMED_BATTLE_VERDICTS_ONLY,days,daily,
  limits:{ordersPerSideP95:q(orders,.95),ordersPerSideMax:orders.length?Math.max(...orders):null,endTickP95:q(ticks,.95),endTickMax:ticks.length?Math.max(...ticks):null},
  cost:{stepsTotal:rows.reduce((n,r)=>n+Number(r.steps),0),computeMsP95:q(rows.map(r=>Number(r.compute_ms)),.95),portionsP95:q(rows.map(r=>Number(r.portions)),.95)},
  hostHash:{matched:rows.filter(r=>r.host_hash_match===1).length,mismatched:rows.filter(r=>r.host_hash_match===0).length},
  outcomes:details,determinismFailures:failures.filter(f=>f.detail==='determinism').length,recentFailures:failures,
  attention:disputedShare>.01?'Доля спорных боёв выше 1%: сначала проверить детерминизм кода.':null}
}
