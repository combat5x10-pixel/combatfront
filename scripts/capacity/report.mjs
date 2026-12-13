import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
const args=Object.fromEntries(process.argv.slice(2).map(s=>{const[k,...v]=s.replace(/^--/,'').split('=');return[k,v.join('=')]}))
if(!args.baseline||!args.candidate||!args.out)throw Error('Required --baseline=<result.json> --candidate=<result.json> --out=<report.json>')
const baseline=JSON.parse(readFileSync(resolve(args.baseline),'utf8')),candidate=JSON.parse(readFileSync(resolve(args.candidate),'utf8'))
const mismatches=[]
for(const key of['mode','rooms','playersPerRoom','durationSeconds','snapshotSeconds','commandSeconds','setupConcurrency','timeoutMs','transport'])if(baseline.config?.[key]!==candidate.config?.[key])mismatches.push('config.'+key)
for(const key of['id','seed','ageSeconds','maxInitialTroops','maxReserve','trajectoryRepeated'])if(baseline.fixture?.[key]!==candidate.fixture?.[key])mismatches.push('fixture.'+key)
if(!baseline.load||!candidate.load)throw Error('Both runs must contain measured results')
const metric=(name,before,after,unit)=>({name,before,after,unit,changePercent:typeof before==='number'&&before!==0&&typeof after==='number'?100*(after-before)/before:null})
const due=r=>Object.values(r.scheduling).reduce((s,v)=>s+v.due,0)
const rows=[metric('HTTP p95',baseline.timing.handlerOrHttpMs.p95,candidate.timing.handlerOrHttpMs.p95,'ms'),metric('Worker p95',baseline.timing.serverMs.p95,candidate.timing.serverMs.p95,'ms'),metric('D1 awaited p95',baseline.timing.databaseMs.p95,candidate.timing.databaseMs.p95,'ms'),metric('Skipped schedule',100*baseline.load.skippedBackpressure/due(baseline),100*candidate.load.skippedBackpressure/due(candidate),'%'),metric('Completed throughput',baseline.load.achievedRps,candidate.load.achievedRps,'responses/s'),metric('Response traffic',baseline.traffic.downloadBytesPerSecond,candidate.traffic.downloadBytesPerSecond,'bytes/s'),metric('Request traffic',baseline.traffic.uploadBytesPerSecond,candidate.traffic.uploadBytesPerSecond,'bytes/s')]
const report={schema:2,comparable:mismatches.length===0,mismatches,baseline:{sourceHash:baseline.sourceHash,wire:baseline.config.wire,load:baseline.load,slo:baseline.slo,correctness:baseline.correctness},candidate:{sourceHash:candidate.sourceHash,wire:candidate.config.wire,load:candidate.load,slo:candidate.slo,correctness:candidate.correctness},metrics:rows,limitations:['Separate deployment/network conditions may differ; repeat samples before inferring capacity','Synthetic backend routes only, not real-player CCU','Throughput must be read with skipped slots, early-stop reasons and semantic checks','Sequential deployment comparison does not imply a continuous soak']}
const out=resolve(args.out);mkdirSync(dirname(out),{recursive:true});writeFileSync(out,JSON.stringify(report,null,2)+'\n')
const number=v=>typeof v==='number'?v.toFixed(2):'unknown'
const md=['# Baseline / candidate comparison','',`Comparable workload: ${report.comparable?'yes':'NO: '+mismatches.join(', ')}. Candidate SLO: ${candidate.slo?.passed?'passed':'failed'}.`,'','| Metric | Baseline | Candidate | Change |','| --- | ---: | ---: | ---: |',...rows.map(r=>`| ${r.name} (${r.unit}) | ${number(r.before)} | ${number(r.after)} | ${r.changePercent===null?'—':number(r.changePercent)+'%'} |`),'',...report.limitations.map(v=>'- '+v),'']
writeFileSync(out.replace(/\.json$/,'')+'.md',md.join('\n'))
console.log(JSON.stringify({event:'comparison-report',out,comparable:report.comparable,candidateSloPassed:!!candidate.slo?.passed}))
process.exitCode=report.comparable?0:2
