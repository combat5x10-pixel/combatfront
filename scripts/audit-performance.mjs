// Deterministic offline workload. Includes simulation, AI, logistics and recording.
import {build} from 'esbuild';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {relative} from 'node:path';
const temp=mkdtempSync(join(tmpdir(),'combat-perf-'));
try {
 const source=`
 import {createBrigade,tickBrigade} from './src/game/brigade/model';
 import {emptyBriefing} from './src/game/brigade/briefing';
 import {operationTemplate} from './shared/operations.mjs';
 import {operationProgress} from './src/game/brigade/operations';
 const stats=(values)=>{const a=[...values].sort((a,b)=>a-b);return {samples:a.length,p50:a[Math.floor(a.length*.5)],p95:a[Math.floor(a.length*.95)],p99:a[Math.floor(a.length*.99)],max:a.at(-1),over16ms:a.filter(x=>x>16.67).length}};
 export function run(){const rows=[];for(const count of [3,5,7,9])for(const operation of [false,true]){
 const profile=emptyBriefing();if(operation)profile.operations=Object.fromEntries(Array.from({length:9},(_,i)=>[i,{...operationTemplate(),id:'audit-'+i,issuedAt:1,rows:[9,10],coveragePercent:80,squadMin:7,squadMax:15}]));
 const start=performance.now(),s=createBrigade({count,seed:731,difficulty:'exam',officers:'ai',briefings:{blue:profile}}),initMs=performance.now()-start;
 if(operation)s.sectors.forEach(sec=>sec.game.blueBases.forEach(b=>b.troops=40));
 const humans=operation?new Set(Array.from({length:count},(_,i)=>'red:'+i)):new Set();
 const samples=[];for(let i=0;i<1800&&!s.winner;i++){const t=performance.now();tickBrigade(s,.1,humans,operation?[]:['red']);samples.push(performance.now()-t)}
 const jsonStart=performance.now(),bytes=JSON.stringify(s).length,serializeMs=performance.now()-jsonStart;
 rows.push({count,operation,initMs,seconds:s.time,tick:stats(samples),serializeMs,snapshotBytes:bytes,completion:operation?s.sectors.map(sec=>{const p=operationProgress(sec,'blue');return {occupied:p.occupied,reachable:p.reachable,requested:p.requested}}):null});
 }return {node:process.version,platform:process.platform,rows}}
 `;
 const baseline=process.argv.includes('--baseline');
 const plugins=baseline?[{name:'baseline',setup(b){b.onLoad({filter:/\.(ts|mjs)$/},args=>{
  const path=relative(process.cwd(),args.path).replaceAll('\\','/');
  if(!['src/game/brigade/defense.ts','src/game/brigade/battalion-ai.ts','src/game/brigade/model.ts'].includes(path))return;
  return {contents:execFileSync('git',['show','b97588e17b34f66db8e4391494d4ff7916f2144a:'+path],{encoding:'utf8'}),loader:'ts'};
 })}}]:[];
 await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',loader:{'.webp':'file'},plugins,outfile:join(temp,'run.mjs'),logLevel:'silent'});
 const {run}=await import(pathToFileURL(join(temp,'run.mjs')).href);
 const result=run();const output=process.argv[2];if(output)writeFileSync(output,JSON.stringify(result,null,2));
 console.log(JSON.stringify(result));
}finally{rmSync(temp,{recursive:true,force:true})}
