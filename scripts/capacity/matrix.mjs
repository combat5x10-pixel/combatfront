import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {FIXTURE,fingerprint,assertStagingOrigin} from './support.mjs'
const args=Object.fromEntries(process.argv.slice(2).map(s=>{const[k,...v]=s.replace(/^--/,'').split('=');return[k,v.join('=')||'true']}))
if(!args.profiles||!args.out)throw Error('Required: --profiles=<JSON with baseline/candidate runner and origin> --out=<directory>; --plan=quick|stages|soak or --planFile=<JSON array>')
const profiles=JSON.parse(readFileSync(resolve(args.profiles),'utf8')),out=resolve(args.out),planName=args.plan??'quick'
mkdirSync(out,{recursive:true})
const atomic=(path,value)=>{writeFileSync(path+'.tmp',JSON.stringify(value,null,2)+'\n');renameSync(path+'.tmp',path)}
const shape=(id,rooms,players,seconds=1200,mode='brigade')=>({id,rooms,players,seconds,mode,maxRps:Math.ceil(rooms*(mode==='workshop'?12:players/1.1+2/1.2+(players-1)/5)*1.05)})
const plans={quick:[shape('same-5rooms-2players',5,2,60)],stages:[shape('20players-spread',10,2),shape('20players-dense',1,20),shape('50players-spread',25,2),shape('50players-dense',5,10),shape('100players-spread',50,2),shape('100players-dense',5,20)],workshop:[shape('20players-workshop',10,2,1200,'workshop'),shape('50players-workshop',25,2,1200,'workshop'),shape('100players-workshop',50,2,1200,'workshop')],soak:[shape('4h-soak',Number(args.rooms??5),Number(args.players??2),14400,args.mode??'brigade')]}
const plan=args.planFile?JSON.parse(readFileSync(resolve(args.planFile),'utf8')):plans[planName]
if(!Array.isArray(plan)||!plan.length)throw Error('Unknown or empty plan')
const names=args.targets?args.targets.split(','):planName==='quick'?['baseline','candidate']:['candidate']
for(const name of names){const p=profiles[name];if(!p?.runner||!p.sourceHash)throw Error('Each profile needs runner and sourceHash: '+name);if((p.transport??'http')==='http')assertStagingOrigin(p.origin);if(!['legacy','packed'].includes(p.wire??'legacy'))throw Error('Invalid wire profile')}
const identity=fingerprint({fixture:FIXTURE,profiles,plan,names}),checkpointFile=join(out,'checkpoint.json')
const checkpoint=args.resume&&existsSync(checkpointFile)?JSON.parse(readFileSync(checkpointFile,'utf8')):{schema:2,identity,fixtureId:FIXTURE.id,createdAt:new Date().toISOString(),runs:{}}
if(checkpoint.identity!==identity)throw Error('Resume profile/plan/source hash changed; use a new output directory')
if(args.credentialsStdin&&process.stdin.isTTY){execFileSync('stty',['-echo'],{stdio:['inherit','ignore','ignore']});console.log('Ready for profile credential JSON on stdin (input is hidden).')}
const credentials=args.credentialsStdin?JSON.parse(await new Promise(resolve=>{const lines=createInterface({input:process.stdin,terminal:false});lines.once('line',line=>{lines.close();resolve(line)})})):{}
let interrupted=false,currentChild
for(const signal of['SIGINT','SIGTERM'])process.on(signal,()=>{interrupted=true;currentChild?.kill('SIGTERM')})
const summary=[]
for(const stage of plan){
 let stageFailed=false
 for(const name of names){
  const id=stage.id+'--'+name,p=profiles[name],resultFile=join(out,id+'.json'),previous=checkpoint.runs[id]
  if(previous?.status==='passed'){summary.push(previous);continue}
  if(previous?.status==='failed'&&!args.retryFailed){console.log(JSON.stringify({event:'blocked-by-failed-stage',id,resultFile}));stageFailed=true;break}
  if(interrupted)break
  const transport=p.transport??'http',key=credentials[name]?.key??(p.keyEnv?process.env[p.keyEnv]:process.env.LOADTEST_KEY),bypass=credentials[name]?.bypass??(p.tokenEnv?process.env[p.tokenEnv]:process.env.SITES_SERVICE_TOKEN)
  if(transport==='http'&&(!key||!bypass))throw Error('Missing private staging credentials for '+name)
  const cli=[resolve(p.runner),`--transport=${transport}`,`--targetLabel=${name}`,`--expectedSourceHash=${p.sourceHash}`,`--wire=${p.wire??'legacy'}`,`--mode=${stage.mode??'brigade'}`,`--rooms=${stage.rooms}`,`--players=${stage.players}`,`--seconds=${stage.seconds}`,`--maxRps=${stage.maxRps}`,`--timeoutMs=${p.timeoutMs??30000}`,`--setupConcurrency=${p.setupConcurrency??4}`,`--replayReadbackRooms=${p.replayReadbackRooms??1}`,`--out=${resultFile}`]
  if(transport==='http')cli.push(`--url=${p.origin}`,'--credentialsStdin=true')
  if(p.slo)cli.push('--slo='+JSON.stringify(p.slo))
  checkpoint.runs[id]={id,status:'running',startedAt:new Date().toISOString(),stage,target:name,resultFile};atomic(checkpointFile,checkpoint)
  console.log(JSON.stringify({event:'stage-start',id,players:stage.rooms*stage.players,seconds:stage.seconds}))
  const exitCode=await new Promise((resolveExit,reject)=>{currentChild=spawn(process.execPath,cli,{stdio:['pipe','inherit','inherit'],env:process.env});currentChild.once('error',reject);currentChild.once('exit',(code,signal)=>resolveExit(code??(signal?130:2)));currentChild.stdin.end(transport==='http'?JSON.stringify({key,bypass})+'\n':'')})
  currentChild=undefined
  const result=existsSync(resultFile)?JSON.parse(readFileSync(resultFile,'utf8')):null
  const row={...checkpoint.runs[id],status:exitCode===0&&result?.slo?.passed?'passed':'failed',exitCode,finishedAt:new Date().toISOString(),slo:result?.slo??null,load:result?.load??null,timing:result?.timing??null,correctness:result?.correctness??null}
  checkpoint.runs[id]=row;atomic(checkpointFile,checkpoint);summary.push(row)
  if(row.status!=='passed')stageFailed=true
 }
 // Always finish the same-load baseline/candidate comparison, but never
 // escalate to a larger load after a failed SLO or interrupted run.
 if(stageFailed||interrupted)break
}
const report={schema:2,identity,fixtureId:FIXTURE.id,plan:planName,completedAt:new Date().toISOString(),runs:Object.values(checkpoint.runs),interrupted,warning:'Backend route benchmark only; not certified real-player CCU. Resume never starts a future scheduled job.'}
atomic(join(out,'comparison.json'),report)
const lines=['# Capacity comparison','',report.warning,'','| Stage | Target | Result | Players | HTTP p95 ms | Server p95 ms | Skipped % | Delivery |','| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |']
for(const r of report.runs){const x=r.slo?.actual;lines.push(`| ${r.stage.id} | ${r.target} | ${r.status} | ${r.load?.players??'-'} | ${x?.httpP95Ms?.toFixed(1)??'-'} | ${x?.serverP95Ms?.toFixed(1)??'-'} | ${x?(100*x.skippedRate).toFixed(1):'-'} | ${r.correctness?`${r.correctness.delivered}/${r.correctness.submitted}`:'-'} |`)}
writeFileSync(join(out,'comparison.md'),lines.join('\n')+'\n')
console.log(JSON.stringify({event:'matrix-complete',out,stages:Object.keys(checkpoint.runs).length,interrupted}))
process.exitCode=interrupted?130:report.runs.some(r=>r.status!=='passed')?3:0
