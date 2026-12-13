// Repeatable simulation workload; no network, model calls or real account data.
// Compare exact state and replay hashes as well as timing, against a Git revision.
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,relative} from 'node:path';
import {comparePerformance,comparePolicyPerformance} from './performance-budget.mjs';
const baseline=process.argv.find(x=>x.startsWith('--baseline='))?.slice(11);
const releasedPolicy='9fca9f92d167993d6a3796423e9711896009bff2';
const releasedDefense='9344c1fbf9ff463fea040a9dbd5595f248b5a40e';
const output=process.argv.find(x=>x.startsWith('--output='))?.slice(9);
const check=process.argv.includes('--check');
const runs=Number(process.argv.find(x=>x.startsWith('--runs='))?.slice(7)??(check?3:1));
if(!Number.isSafeInteger(runs)||runs<1||runs>10)throw Error('--runs must be 1..10');
if(check&&!baseline)throw Error('--check requires --baseline=<commit>');
const temp=mkdtempSync(join(tmpdir(),'combat-runtime-'));
const source=`
import {createHash} from 'node:crypto';
import {sampleSerialization} from './scripts/benchmark-serialization.mjs';
import {createBrigade,tickBrigade} from './src/game/brigade/model';
import {initGameState} from './src/core/mechanics/mechanic1/init';
import {createMatchConfig} from './src/core/match';
import {createBotCtx,updateBot} from './src/core/mechanics/mechanic1/bot';
import {updateGameState} from './src/core/mechanics/mechanic1/update';
Date.now=()=>1700000000000;
globalThis.fetch=()=>{throw Error('Network forbidden in performance benchmark')};
const rows=[],humans=new Set(),defenseRevision=process.argv.includes('--defense-v1')?1:2,defense=process.argv.includes('--defense')||process.argv.includes('--defense-v1'),newPolicy=defense||process.argv.includes('--new-policy'),mobileLegacy=process.argv.includes('--mobile-legacy');
const measure=(name,state,tick,done)=>{const samples=[];for(let i=0;i<1800&&!done();i++){const t=performance.now();tick();samples.push(performance.now()-t)}samples.sort((a,b)=>a-b);const {json,...serialization}=sampleSerialization(state);rows.push({...serialization,name,terminal:done(),ticks:samples.length,meanMs:samples.reduce((a,b)=>a+b,0)/samples.length,p95Ms:samples[Math.floor(samples.length*.95)],p99Ms:samples[Math.floor(samples.length*.99)],maxMs:samples.at(-1),over16ms:samples.filter(n=>n>16.67).length,bytes:Buffer.byteLength(json),sha256:createHash('sha256').update(json).digest('hex')})};
for(const seed of [731,729]){
 const s=createBrigade({count:9,seed,difficulty:'exam',officers:'ai'});
 if(!defense){delete s.config.defenseRules;if(s.recording)delete s.recording.config.defenseRules;}else{s.config.defenseRules=defenseRevision;if(s.recording)s.recording.config.defenseRules=defenseRevision;}
 if(!newPolicy){delete s.config.tacticalRules;if(s.recording)delete s.recording.config.tacticalRules;}
 if(!newPolicy&&!mobileLegacy){
  // Exact equivalence covers the preserved legacy movement/contact rules.
  delete s.config.artilleryMobility;
  if(s.recording)delete s.recording.config.artilleryMobility;
  for(const sector of s.sectors)delete sector.game.match.artilleryMobility;
 }
 measure('brigade-'+seed,s,()=>tickBrigade(s,.05,humans,['red']),()=>!!s.winner)
}
if(defense||!newPolicy&&!mobileLegacy)for(const map of ['ravines-v1','mining-v1']){const g=initGameState('blue',{match:createMatchConfig(map,'blue',731)}),blue=createBotCtx('exam'),red=createBotCtx('exam');if(defense)blue.defenseRules=red.defenseRules=defenseRevision;measure(map,{g,blue,red},()=>{updateGameState(g,.05);updateBot(g,blue,{side:'blue'});updateBot(g,red,{side:'red'})},()=>g.phase!=='playing')}
console.log(JSON.stringify(rows));
`;
try{
 const result={node:process.version,releasedPolicy,releasedDefense,baseline:baseline??null,runs,workloadContracts:{
  serialization:'Seven live-state samples per workload. Clear previous JSON and collect before each sample; retain stringify allocation/GC inside its timer. Gate serializeMs and paired (GC + stringify) checkpointMs separately at the same 35% budget; report GC and live heap. Simulation ticks retain natural GC, and state is never JSON-normalized.',
  beforeAfter:'Exact state/replay equivalence: legacy controller and legacy artillery movement/contact rules; ordinary battalion workloads unchanged.',
  beforeMobileAfterMobile:'Same original mobile-artillery workload and legacy controller. Ground capture now stops mobile guns, so outcomes may intentionally differ; repeated-run determinism, complete runs and the existing 35% CPU/state-growth limits remain mandatory.',
  afterMobileNewPolicy:'Same current mobile-artillery rules; compare legacy and tacticalRules:1 AI controllers with the existing complete-run and cost limits.',
  released:'Exact v204 state and replay hash equivalence with tacticalRules:1 and mobile guns, without defenseRules.',
  defenseV1:'Exact v206 state and replay hash equivalence for saved defenseRules:1 brigade and standalone controller workloads.',
  defense:'Compare defenseRules:2 against preserved defenseRules:1 on identical mobile brigade and standalone battalion workloads.'
 }};
 // A corrected contact mechanic must not preserve the old escape bug merely
 // to match a historical hash. Keep its original mobile workload as an explicit
 // before/after cost check, alongside strict legacy equivalence and modern AI.
 const labels=baseline?['before','after','beforeMobile','afterMobile','released','newPolicy','beforeDefense','afterDefense','defense']:['after','afterMobile','newPolicy','afterDefense','defense'];
 const files=new Map(),measurements=new Map(labels.map(label=>[label,[]]));
 for(const label of labels){
  const revision=label==='released'?releasedPolicy:label==='beforeDefense'?releasedDefense:baseline;
  const plugins=(label==='before'||label==='beforeMobile'||label==='released'||label==='beforeDefense')?[{name:'baseline',setup(b){b.onLoad({filter:/\.(ts|mjs|json)$/},args=>{
   const path=relative(process.cwd(),args.path).replaceAll('\\','/');if(!/^(src|shared)\//.test(path))return;
   return {contents:execFileSync('git',['show',revision+':'+path],{encoding:'utf8',maxBuffer:8e6}),loader:path.endsWith('.json')?'json':'ts'};
  })}}]:[];
  const file=join(temp,label+'.mjs');
  await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',loader:{'.webp':'file'},plugins,outfile:file,logLevel:'silent'});
  files.set(label,file);
 }
 // Pair each round on the same host load and alternate its execution order.
 // The same scenarios, sample counts, statistics and hard budgets still apply.
 for(let run=0;run<runs;run++){
  for(const label of run%2?[...labels].reverse():labels){
   const profile=process.argv.includes('--profile')?['--cpu-prof','--cpu-prof-dir=/tmp','--cpu-prof-name=combat-runtime-'+label+'.cpuprofile']:[];
   measurements.get(label).push(JSON.parse(execFileSync(process.execPath,['--expose-gc',...profile,files.get(label),...(label==='defense'?['--defense']:label==='beforeDefense'||label==='afterDefense'?['--defense-v1']:label==='newPolicy'||label==='released'?['--new-policy']:label.endsWith('Mobile')?['--mobile-legacy']:[])],{encoding:'utf8',timeout:180000,maxBuffer:8e6})));
  }
  console.error('paired run '+(run+1)+'/'+runs+' complete');
 }
 for(const label of labels){
  const trials=measurements.get(label);
  result[label]=trials[0].map((row,index)=>{
    if(!trials.every(trial=>trial[index].sha256===row.sha256))throw Error(label+': non-deterministic simulation '+row.name);
    const median=key=>trials.map(trial=>trial[index][key]).sort((a,b)=>a-b)[Math.floor(runs/2)];
    const {serializationSamples,...summary}=row;
    return {...summary,...Object.fromEntries(['meanMs','p95Ms','p99Ms','maxMs','over16ms','serializeMs','checkpointMs','gcMs','liveHeapBytes'].map(key=>[key,median(key)])),serializationRuns:trials.map(trial=>trial[index].serializationSamples)};
  });
  console.error(label+' complete');
 }
 if(baseline){result.identical=result.before.every((row,i)=>row.sha256===result.after[i].sha256);if(!result.identical)process.exitCode=1}
 result.mechanicFailures=baseline?comparePolicyPerformance(result.beforeMobile,result.afterMobile).map(message=>'Artillery contact correction: '+message):[];
 result.releasedFailures=baseline?comparePerformance(result.released,result.newPolicy).map(message=>'v204 continuation: '+message):[];
 result.policyFailures=comparePolicyPerformance(result.afterMobile,result.newPolicy);
 result.defenseV1Failures=baseline?comparePerformance(result.beforeDefense,result.afterDefense).map(message=>'v206 defense continuation: '+message):[];
 const prior=result.afterDefense;
 result.defenseFailures=comparePolicyPerformance(prior,result.defense).map(message=>'Defense AI: '+message);
 if(result.defenseV1Failures.length||result.releasedFailures.length||result.defenseFailures.length||result.mechanicFailures.length||result.policyFailures.length)process.exitCode=1;
 if(check){result.failures=[...comparePerformance(result.before,result.after),...result.mechanicFailures,...result.policyFailures,...result.releasedFailures,...result.defenseV1Failures,...result.defenseFailures];if(result.failures.length)process.exitCode=1}
 if(output)writeFileSync(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}finally{rmSync(temp,{recursive:true,force:true})}
