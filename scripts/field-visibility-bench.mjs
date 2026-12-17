// Field-rules visibility bench: what each commander's map shows of the enemy
// in AI-vs-AI battles, per mode. Diagnoses "blindness" in the entrench modes.
//
//   node scripts/field-visibility-bench.mjs [--rules=classic,entrench,entrench-links]
//     [--maps=flat-v1,valley-v1,...] [--seeds=2] [--seed-base=101] [--max-seconds=600] [--jobs=4]
//     [--revision=1]   (field modes under an older rule revision, for comparison)
import {build} from 'esbuild'
import {spawn} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir,cpus} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(fileURLToPath(new URL('..',import.meta.url)))
const arg=(name,fallback)=>process.argv.find(a=>a.startsWith(`--${name}=`))?.slice(name.length+3)??fallback
const modes=arg('rules','classic,entrench,entrench-links').split(',')
const maps=arg('maps','flat-v1,valley-v1,mining-v1,ravines-v1,floodplain-v1').split(',')
const seeds=Number(arg('seeds','2')),seedBase=Number(arg('seed-base','101')),maxSeconds=Number(arg('max-seconds','600'))
const jobs=Math.max(1,Number(arg('jobs',String(Math.min(6,Math.max(1,cpus().length-2))))))
const revision=arg('revision')?Number(arg('revision')):undefined
const tasks=[]
for(const mode of modes)for(const map of maps)for(let s=0;s<seeds;s++){
 const seed=seedBase+s*7919
 tasks.push({id:`${mode}:${map}:${seed}`,map,seed,maxSeconds,...(mode==='classic'?{}:{fieldRules:mode,...(revision?{fieldRevision:revision}:{})})})
}
const pct=(a,b)=>b?Math.round(1000*a/b)/10:null
const tmp=mkdtempSync(join(tmpdir(),'field-visibility-'))
try{
 await build({entryPoints:[join(root,'scripts/field-visibility-runner.ts')],bundle:true,platform:'node',format:'esm',outfile:join(tmp,'runner.mjs'),loader:{'.webp':'file','.png':'file'},logLevel:'silent',
  banner:{js:"import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"}})
 const shares=Array.from({length:Math.min(jobs,tasks.length)},(_,i)=>tasks.filter((_,j)=>j%jobs===i))
 const results=(await Promise.all(shares.map((share,i)=>new Promise((ok,fail)=>{
  const file=join(tmp,`tasks-${i}.json`);writeFileSync(file,JSON.stringify(share))
  const child=spawn(process.execPath,[join(tmp,'runner.mjs'),file],{stdio:['ignore','pipe','inherit']})
  let out='';child.stdout.on('data',d=>out+=d)
  child.on('close',code=>code===0?ok(JSON.parse(out)):fail(new Error(`worker ${i} exited ${code}`)))
 })))).flat()
 const report={maps,seeds,maxSeconds,...(revision?{revision}:{}),modes:{}}
 for(const mode of modes){
  const rows=results.filter(r=>r.mode===mode),sides=rows.flatMap(r=>[r.sides.blue,r.sides.red])
  const sum=f=>sides.reduce((t,s)=>t+f(s),0)
  const share=k=>{const all=sum(s=>s[k].fresh+s[k].stale+s[k].unseen);return {fresh:pct(sum(s=>s[k].fresh),all),stale:pct(sum(s=>s[k].stale),all),unseen:pct(sum(s=>s[k].unseen),all)}}
  const worst=sides.map(s=>Math.min(...(s.perMinute.length?s.perMinute:[1]))).sort((a,b)=>a-b)
  report.modes[mode]={battles:rows.length,ended:rows.filter(r=>r.winner!==null).length,meanSeconds:Math.round(rows.reduce((t,r)=>t+r.seconds,0)/Math.max(1,rows.length)),
   endReasons:rows.reduce((m,r)=>(m[r.endReason??'timeout']=(m[r.endReason??'timeout']??0)+1,m),{}),
   enemyPosts:share('posts'),enemyColumns:share('columns'),enemyTroops:share('troops'),enemyNear:share('near'),
   ownPostsLinked:pct(sum(s=>s.ownLinked),sum(s=>s.ownPosts)),contactPostsLinked:pct(sum(s=>s.contactLinked),sum(s=>s.contactPosts)),columnsLinked:pct(sum(s=>s.columnsLinked),sum(s=>s.ownColumns)),
   shooterTicks:sum(s=>s.shooterSeconds),shooterUnseen:pct(sum(s=>s.shooterUnseen),sum(s=>s.shooterSeconds)),shooterNotEvenStale:pct(sum(s=>s.shooterNotEvenStale),sum(s=>s.shooterSeconds)),
   unseenShooterCauses:{links:sum(s=>s.causes.links),concealment:sum(s=>s.causes.concealment),other:sum(s=>s.causes.other)},
   blindUnderFireShare:pct(sum(s=>s.blindUnderFire),sum(s=>s.samples)),
   worstMinuteFreshTroops:{min:worst[0],median:worst[Math.floor(worst.length/2)]},
   perMinuteFreshTroops:sides.slice(0,4).map(s=>s.perMinute)}
 }
 console.log(JSON.stringify(report,null,1))
}finally{rmSync(tmp,{recursive:true,force:true})}
