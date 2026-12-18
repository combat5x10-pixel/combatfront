// Doctrine test bench (ТЗ 14.12.2026, section 10). AI against AI on paired
// seeds: every (map, seed) is played twice with the controllers swapping sides,
// so side and first-mover effects cancel. No provider calls, no network.
//
//   node scripts/doctrine-bench.mjs [--experiment=a|b|c|d|rr|all] [--maps=flat-v1,valley-v1]
//     [--seeds=4] [--seed-base=101] [--max-seconds=600] [--jobs=4] [--output=result.json]
//     [--rules=classic|entrench|entrench-links] [--doctrine=depth|active|offensive|deceptive] [--endgame=0|1]
//     [--ablate=screen,reserve,fire,trickle,depthlimit,...]
//   node scripts/doctrine-bench.mjs --experiment=learn [--series=20] [--opponent=fixed,scripted]
//     [--maps=...] [--seed-base=101] [--max-seconds=600] [--jobs=4] [--rules=...] [--lesson-rules=1|2]
//
// learn (lessonRules:1): a learning series. One AI commander (exam with
//   tempo+doctrine) plays --series battles in a row on one map and side (new
//   seed each battle); after every battle its side's doctrinal findings of the
//   opponent's report update its lessons, which it takes into the next battle.
//   Every series is also played without learning (same seeds) as the control.
//   Opponents: fixed — the same controller without lessons; scripted — a
//   «player-like» exam controller that raids the learner's gun along its weaker
//   flank every 45 s. Reported per opponent and condition: score of battles
//   1–10 and of the last 10 with a 95% Wilson interval, and per rule the share
//   of battles violating it in the first 10 against the last 10.
//
// Experiments (controller A is the candidate, B the reference):
//   a  exam with tempoRules:1      vs exam without (current unlimited tempo)
//   b  exam with tempoRules:1      vs adaptive with tempoRules:1
//   c  exam with tempo+doctrineRules:1 vs exam with tempoRules:1 (budget only)
//   d  exam with tempo+doctrineRules:1 vs exam without either (unlimited)
//   rr every doctrine against every other (exam, tempo+doctrine on both seats)
// Doctrine controllers take the seat's seed-chosen doctrine unless --doctrine
// fixes the candidate's; per-doctrine scores of the candidate are reported.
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
const fixed=arg('doctrine')
const doctrineA={label:`exam+tempo+doctrine${fixed?':'+fixed:''}`,difficulty:'exam',tempoRules:true,doctrineRules:true,...(fixed?{doctrine:fixed}:{})}
EXPERIMENTS.c={name:'exam+tempo+doctrineRules:1 vs exam+tempoRules:1',A:doctrineA,B:{label:'exam+tempo',difficulty:'exam',tempoRules:true}}
EXPERIMENTS.d={name:'exam+tempo+doctrineRules:1 vs exam (unlimited)',A:doctrineA,B:{label:'exam',difficulty:'exam'}}
const DOCTRINES=['defense-in-depth','active-defense','offensive','deceptive']
for(let i=0;i<DOCTRINES.length;i++)for(let j=i+1;j<DOCTRINES.length;j++){
 const ctl=d=>({label:d,difficulty:'exam',tempoRules:true,doctrineRules:true,doctrine:d})
 EXPERIMENTS[`${DOCTRINES[i]}-${DOCTRINES[j]}`]={name:`${DOCTRINES[i]} vs ${DOCTRINES[j]}`,A:ctl(DOCTRINES[i]),B:ctl(DOCTRINES[j])}
}
const rules=arg('rules','classic')
// Ablation of doctrine principles in the workers (see DOCTRINE_ABLATION).
const ablate=arg('ablate','');if(ablate)process.env.DOCTRINE_ABLATE=ablate
if(!['classic','entrench','entrench-links'].includes(rules))throw new Error(`Unknown rules ${rules}`)
const expand=id=>id==='rr'?Object.keys(EXPERIMENTS).filter(k=>k.includes('-')):[id]
const chosen=arg('experiment','all')==='all'?['a','b','c','d']:arg('experiment','all').split(',').flatMap(expand)
const maps=arg('maps','flat-v1,valley-v1,mining-v1,ravines-v1,floodplain-v1').split(',')
const seeds=Number(arg('seeds','4')),seedBase=Number(arg('seed-base','101')),maxSeconds=Number(arg('max-seconds','600'))
const endgame=arg('endgame','0')==='1'
const jobs=Math.max(1,Number(arg('jobs',String(Math.min(6,Math.max(1,cpus().length-2))))))

const tasks=[]
for(const id of chosen.filter(id=>id!=="learn")){
 const e=EXPERIMENTS[id];if(!e)throw new Error(`Unknown experiment ${id}`)
 for(const map of maps)for(let s=0;s<seeds;s++){
  const seed=seedBase+s*7919
  const field=rules==='classic'?{}:{fieldRules:rules}
  // --endgame=1: both seats get endgameRules:1 (remnants hunt the enemy gun), as new training controllers do.
  const A=endgame?{...e.A,endgameRules:true}:e.A,B=endgame?{...e.B,endgameRules:true}:e.B
  tasks.push({id:`${id}:${map}:${seed}:A-blue`,map,seed,blue:A,red:B,maxSeconds,...field})
  tasks.push({id:`${id}:${map}:${seed}:A-red`,map,seed,blue:B,red:A,maxSeconds,...field})
 }
}

/** 95% Wilson score interval for k successes out of n. */
function wilson(k,n,z=1.96){
 if(!n)return [0,1]
 const p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d
 return [Math.max(0,c-h),Math.min(1,c+h)]
}
const round=(n,d=2)=>Math.round(n*10**d)/10**d

/** Workers run the bundled runner on their share of the tasks. */
async function runWorkers(tmp,list){
 const shares=Array.from({length:Math.min(jobs,list.length)},(_,i)=>list.filter((_,j)=>j%jobs===i))
 return (await Promise.all(shares.map((share,i)=>new Promise((ok,fail)=>{
  const file=join(tmp,`tasks-${i}.json`);writeFileSync(file,JSON.stringify(share))
  const child=spawn(process.execPath,[join(tmp,'runner.mjs'),file],{stdio:['ignore','pipe','inherit']})
  let out='';child.stdout.on('data',d=>out+=d)
  child.on('close',code=>code===0?ok(JSON.parse(out)):fail(new Error(`worker ${i} exited ${code}`)))
 })))).flat()
}
async function buildRunner(tmp){
 await build({entryPoints:[join(root,'scripts/doctrine-bench-runner.ts')],bundle:true,platform:'node',format:'esm',outfile:join(tmp,'runner.mjs'),loader:{'.webp':'file','.png':'file'},logLevel:'silent',
  alias:{'@core':join(root,'src/core')},define:{'import.meta.env':'{}'},
  banner:{js:"import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"}})
}
if(arg('experiment','all')==='learn'){
 const battles=Number(arg('series','20')),opponents=arg('opponent','fixed,scripted').split(','),lessonRules=Number(arg('lesson-rules','2'))
 const learner={label:'exam+tempo+doctrine+lessons',difficulty:'exam',tempoRules:true,doctrineRules:true}
 const OPP={fixed:{label:'exam+tempo+doctrine',difficulty:'exam',tempoRules:true,doctrineRules:true},scripted:{label:'exam+tempo+flank-raid',difficulty:'exam',tempoRules:true,script:'flank-raid'}}
 const field=rules==='classic'?{}:{fieldRules:rules}
 const list=[]
 for(const o of opponents)for(const learn of [true,false])for(const map of maps)for(const side of ['blue','red'])
  list.push({id:`${o}:${learn?'learn':'control'}:${map}:${side}`,series:true,map,seedBase,battles,learnerSide:side,learner,opponent:OPP[o],learn,maxSeconds,lessonRules,...field})
 const tmp=mkdtempSync(join(tmpdir(),'doctrine-bench-'))
 const started=performance.now()
 try{
  await buildRunner(tmp)
  // Longest first: every worker gets whole series.
  const results=await runWorkers(tmp,list)
  const head=Math.min(10,Math.floor(battles/2)),report={generatedAt:new Date().toISOString(),experiment:'learn',lessonRules,rules,maps,battlesPerSeries:battles,window:head,seedBase,maxSeconds,opponents:{}}
  const score=rows=>{const n=rows.length,k=rows.reduce((t,r)=>t+r.score,0),[lo,hi]=wilson(k,n);return {battles:n,score:round(k/Math.max(1,n),3),ci95:[round(lo,3),round(hi,3)]}}
  for(const o of opponents){
   const out=report.opponents[o]={opponent:OPP[o].label}
   for(const cond of ['learn','control']){
    const series=results.filter(r=>r.id.startsWith(`${o}:${cond}:`))
    const first=series.flatMap(s=>s.rows.slice(0,head)),last=series.flatMap(s=>s.rows.slice(-head))
    const rulesSeen=[...new Set(series.flatMap(s=>s.rows.flatMap(r=>Object.keys(r.marks))))].sort((a,b)=>Number(a.slice(1).split('.')[0])-Number(b.slice(1).split('.')[0])||a.localeCompare(b))
    const rate=(rows,rule)=>round(rows.filter(r=>String(r.marks[rule]??'').startsWith('violated')).length/Math.max(1,rows.length),3)
    const costly=(rows,rule)=>round(rows.filter(r=>r.marks[rule]==='violated-costly').length/Math.max(1,rows.length),3)
    const exc=rows=>({perBattle:round(rows.reduce((t,r)=>t+(r.exceptions??0),0)/Math.max(1,rows.length),2),battles:rows.filter(r=>r.exceptions>0).length,
     rules:rows.flatMap(r=>r.exceptionRules??[]).reduce((m,k)=>(m[k]=(m[k]??0)+1,m),{})})
    // A repeated violation: the rule was violated earlier in the same series.
    const repeated=rows=>rows.filter(r=>r.repeat).length
    for(const s of series){const seen=new Set();for(const r of s.rows){const v=Object.entries(r.marks).filter(([,m])=>String(m).startsWith('violated')).map(([k])=>k);r.repeat=v.filter(k=>seen.has(k)).length;r.violations=v.length;v.forEach(k=>seen.add(k))}}
    const per=rows=>round(rows.reduce((t,r)=>t+r.repeat,0)/Math.max(1,rows.length),2),all=rows=>round(rows.reduce((t,r)=>t+r.violations,0)/Math.max(1,rows.length),2)
    out[cond]={series:series.length,scoreFirst:score(first),scoreLast:score(last),scoreAll:score(series.flatMap(s=>s.rows)),
     violationsPerBattle:{first:all(first),last:all(last)},repeatedViolationsPerBattle:{first:per(first),last:per(last)},
     rules:Object.fromEntries(rulesSeen.map(rule=>[rule,{first:rate(first,rule),last:rate(last,rule),costlyFirst:costly(first,rule),costlyLast:costly(last,rule)}])),
     exceptions:{first:exc(first),last:exc(last)},
     ...(cond==='learn'?{finalLessons:Object.fromEntries(series.map(s=>[s.id.split(':').slice(2).join(':'),s.final]))}:{})}
    void repeated
   }
  }
  report.wallSeconds=round((performance.now()-started)/1000,1)
  const text=JSON.stringify(report,null,1),out=arg('output')
  if(out)writeFileSync(out,text)
  console.log(text)
 }finally{rmSync(tmp,{recursive:true,force:true})}
 process.exit(0)
}

const tmp=mkdtempSync(join(tmpdir(),'doctrine-bench-'))
const started=performance.now()
try{
 await buildRunner(tmp)
 // Round-robin split; each worker plays its share sequentially.
 const results=await runWorkers(tmp,tasks)
 const byId=new Map(results.map(r=>[r.id,r]))
 const report={generatedAt:new Date().toISOString(),rules,...(ablate?{ablate}:{}),maps,seeds,seedBase,maxSeconds,battles:results.length,wallSeconds:0,experiments:{}}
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
  // Candidate score per doctrine actually played, and when its phases began.
  const byDoctrine={}
  for(const r of rows){const a=seat(r,'A'),i=r.intent?.[a];if(!i)continue
   const b=byDoctrine[i.doctrine]??={battles:0,score:0,engagementAt:[],finaleAt:[],finales:0,reserve:0}
   b.battles++;b.score+=r.winner===a?1:r.winner===null||r.winner==='draw'?.5:0;b.reserve+=i.reserve
   const first=ph=>i.phases.find(p=>p.phase===ph)?.t;if(first('engagement')!==undefined)b.engagementAt.push(first('engagement'));if(first('finale')!==undefined)b.finaleAt.push(first('finale'))
   b.finales+=i.phases.filter(p=>p.phase==='finale').length}
  const median=xs=>xs.length?[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]:null
  // Per battle: who won (A = candidate) and how, for diagnosis.
  report.experiments[id].rows=rows.map(r=>[r.id.slice(id.length+1),r.winner===null?'timeout':r.winner==='draw'?'draw':r.winner===seat(r,'A')?'A':'B',r.endReason,r.seconds,r.intent?.[seat(r,'A')]?.doctrine])
  if(Object.keys(byDoctrine).length)report.experiments[id].candidateByDoctrine=Object.fromEntries(Object.entries(byDoctrine).map(([d,b])=>[d,{battles:b.battles,score:round(b.score/b.battles,3),medianEngagementAt:median(b.engagementAt),medianFirstFinaleAt:median(b.finaleAt),finalesPerBattle:round(b.finales/b.battles),reservePerBattle:round(b.reserve/b.battles)}]))
 }
 report.wallSeconds=round((performance.now()-started)/1000,1)
 const text=JSON.stringify(report,null,1),out=arg('output')
 if(out)writeFileSync(out,text)
 console.log(text)
}finally{rmSync(tmp,{recursive:true,force:true})}
