// Doctrine test bench (ТЗ 14.12.2026, section 10). AI against AI on paired
// seeds: every (map, seed) is played twice with the controllers swapping sides,
// so side and first-mover effects cancel. No provider calls, no network.
//
//   node scripts/doctrine-bench.mjs [--experiment=a|b|all] [--maps=flat-v1,valley-v1]
//     [--seeds=4] [--seed-base=101] [--max-seconds=600] [--jobs=4] [--output=result.json]
//
// Experiments (controller A is the candidate, B the reference):
//   a  exam with tempoRules:1      vs exam without (current unlimited tempo)
//   b  exam with tempoRules:1      vs adaptive with tempoRules:1
// Reported per controller: score (win 1, draw ½) with a 95% Wilson interval,
// orders per minute, peak orders in any 10 s, and the share of empty orders:
// merges into an own group, deploys reversed within 10 s, columns destroyed
// before reaching their target.
import {build} from 'esbuild'
import {spawn} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir,cpus} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(fileURLToPath(new URL('..',import.meta.url)))
const arg=(name,fallback)=>process.argv.find(a=>a.startsWith(`--${name}=`))?.slice(name.length+3)??fallback
const EXPERIMENTS={
 a:{name:'exam+tempoRules:1 vs exam (unlimited)',A:{label:'exam+tempo',difficulty:'exam',tempoRules:true},B:{label:'exam',difficulty:'exam'}},
 b:{name:'exam+tempoRules:1 vs adaptive+tempoRules:1',A:{label:'exam+tempo',difficulty:'exam',tempoRules:true},B:{label:'adaptive+tempo',difficulty:'adaptive',tempoRules:true}},
}
const chosen=arg('experiment','all')==='all'?Object.keys(EXPERIMENTS):arg('experiment','all').split(',')
const maps=arg('maps','flat-v1,valley-v1,mining-v1,ravines-v1,floodplain-v1').split(',')
const seeds=Number(arg('seeds','4')),seedBase=Number(arg('seed-base','101')),maxSeconds=Number(arg('max-seconds','600'))
const jobs=Math.max(1,Number(arg('jobs',String(Math.min(6,Math.max(1,cpus().length-2))))))

const tasks=[]
for(const id of chosen){
 const e=EXPERIMENTS[id];if(!e)throw new Error(`Unknown experiment ${id}`)
 for(const map of maps)for(let s=0;s<seeds;s++){
  const seed=seedBase+s*7919
  tasks.push({id:`${id}:${map}:${seed}:A-blue`,map,seed,blue:e.A,red:e.B,maxSeconds})
  tasks.push({id:`${id}:${map}:${seed}:A-red`,map,seed,blue:e.B,red:e.A,maxSeconds})
 }
}

/** 95% Wilson score interval for k successes out of n. */
function wilson(k,n,z=1.96){
 if(!n)return [0,1]
 const p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d
 return [Math.max(0,c-h),Math.min(1,c+h)]
}
const round=(n,d=2)=>Math.round(n*10**d)/10**d

const tmp=mkdtempSync(join(tmpdir(),'doctrine-bench-'))
const started=performance.now()
try{
 await build({entryPoints:[join(root,'scripts/doctrine-bench-runner.ts')],bundle:true,platform:'node',format:'esm',outfile:join(tmp,'runner.mjs'),loader:{'.webp':'file','.png':'file'},logLevel:'silent',
  banner:{js:"import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"}})
 // Round-robin split; each worker plays its share sequentially.
 const shares=Array.from({length:Math.min(jobs,tasks.length)},(_,i)=>tasks.filter((_,j)=>j%jobs===i))
 const results=(await Promise.all(shares.map((share,i)=>new Promise((ok,fail)=>{
  const file=join(tmp,`tasks-${i}.json`);writeFileSync(file,JSON.stringify(share))
  const child=spawn(process.execPath,[join(tmp,'runner.mjs'),file],{stdio:['ignore','pipe','inherit']})
  let out='';child.stdout.on('data',d=>out+=d)
  child.on('close',code=>code===0?ok(JSON.parse(out)):fail(new Error(`worker ${i} exited ${code}`)))
 })))).flat()
 const byId=new Map(results.map(r=>[r.id,r]))
 const report={generatedAt:new Date().toISOString(),maps,seeds,seedBase,maxSeconds,battles:results.length,wallSeconds:0,experiments:{}}
 for(const id of chosen){
  const e=EXPERIMENTS[id],rows=tasks.filter(t=>t.id.startsWith(id+':')).map(t=>byId.get(t.id))
  const seat=(r,who)=>r.id.endsWith('A-blue')===(who==='A')?'blue':'red'
  let wins=0,losses=0,draws=0,timeouts=0
  for(const r of rows){const a=seat(r,'A');if(r.winner===null){timeouts++;draws++}else if(r.winner==='draw')draws++;else if(r.winner===a)wins++;else losses++}
  const n=rows.length,score=wins+draws/2,[lo,hi]=wilson(score,n)
  const tempo=who=>{
   const s=rows.map(r=>r.sides[seat(r,who)]),minutes=rows.reduce((t,r)=>t+r.seconds/60,0),orders=s.reduce((t,x)=>t+x.orders,0),deploys=s.reduce((t,x)=>t+x.deploys,0)
   const gaps=s.map(x=>x.medianGapSeconds).filter(x=>x!==null).sort((a,b)=>a-b)
   return {controller:e[who].label,orders,ordersPerMinute:round(orders/Math.max(1e-9,minutes)),peak10s:{max:Math.max(...s.map(x=>x.peak10s)),mean:round(s.reduce((t,x)=>t+x.peak10s,0)/s.length)},
    medianGapSeconds:gaps.length?round(gaps[Math.floor(gaps.length/2)]):null,deploys,
    empty:{mergeShare:round(s.reduce((t,x)=>t+x.merges,0)/Math.max(1,deploys),3),reversedShare:round(s.reduce((t,x)=>t+x.reversed,0)/Math.max(1,deploys),3),
     destroyedEnRouteShare:round(s.reduce((t,x)=>t+x.destroyedEnRoute,0)/Math.max(1,s.reduce((t,x)=>t+x.tracked,0)),3)}}
  }
  // Per-pair outcome for the candidate (both seats of one map+seed).
  const pairs={better:0,equal:0,worse:0}
  for(let i=0;i<rows.length;i+=2){const v=r=>r.winner===seat(r,'A')?1:r.winner===null||r.winner==='draw'?.5:0,d=v(rows[i])+v(rows[i+1])-1;pairs[d>0?'better':d<0?'worse':'equal']++}
  report.experiments[id]={name:e.name,battles:n,candidate:{wins,losses,draws,timeouts,score:round(score/n,3),ci95:[round(lo,3),round(hi,3)]},pairs,
   meanSeconds:round(rows.reduce((t,r)=>t+r.seconds,0)/n,1),endReasons:rows.reduce((m,r)=>(m[r.endReason??'timeout']=(m[r.endReason??'timeout']??0)+1,m),{}),
   meanJournalBytes:Math.round(rows.reduce((t,r)=>t+r.journalBytes,0)/n),A:tempo('A'),B:tempo('B')}
 }
 report.wallSeconds=round((performance.now()-started)/1000,1)
 const text=JSON.stringify(report,null,1),out=arg('output')
 if(out)writeFileSync(out,text)
 console.log(text)
}finally{rmSync(tmp,{recursive:true,force:true})}
