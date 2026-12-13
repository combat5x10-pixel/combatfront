// CPU-only network-checkpoint workload: no Firebase connection or account data.
// Compare the wire adapter with a Git revision, retaining identical payload bytes.
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const baseline=process.argv.find(value=>value.startsWith('--baseline='))?.slice(11);
if(!baseline)throw Error('Usage: node scripts/benchmark-online-checkpoint.mjs --baseline=<commit>');
const temp=mkdtempSync(join(tmpdir(),'combat-online-checkpoint-'));
const source=`
import {createHash} from 'node:crypto';
import {initGameState} from './src/core/mechanics/mechanic1/init';
import {createFirebaseMatchConfig} from './src/firebase/terrainConfig';
import {createGameSnapshot} from './src/core/mechanics/mechanic1/snapshot';
import {checkpointFirebasePayload} from './src/firebase/checkpointPayload';
import {createBotCtx,updateBot} from './src/core/mechanics/mechanic1/bot';
import {updateGameState} from './src/core/mechanics/mechanic1/update';
Date.now=()=>1700000000000;
globalThis.fetch=()=>{throw Error('Network forbidden in checkpoint benchmark')};
const game=initGameState('blue',{match:createFirebaseMatchConfig('flat-v1','blue',true,17)});
const blue=createBotCtx('exam'),red=createBotCtx('exam');
for(let i=0;i<1200&&game.phase==='playing';i++){updateGameState(game,.05);updateBot(game,blue,{side:'blue'});updateBot(game,red,{side:'red'})}
const stress=structuredClone(game);
const column=stress.columns[0]??{id:'x',side:'blue',x:2,y:3,tx:8,ty:19,troops:1,arrived:false,path:[{col:2,row:3}],pathIndex:0,terrainExposure:1,connected:true,engagement:null,disengagingFromContactIds:[]};
// A separate valid, dense wire fixture exercises path copying. It is not a claim
// that the ordinary 60-second match naturally reaches this many live columns.
stress.columns=Array.from({length:300},(_,i)=>({...structuredClone(column),id:'load-'+i,path:Array.from({length:20},(_,j)=>({col:j%10,row:j}))}));
const rows=[];
for(const [name,state]of [['played-60s',game],['dense-300-columns',stress]])for(const ready of [false,true]){
 const checkpoint={tick:state.tick,state:createGameSnapshot(state),lastMoveKey:null,lastSideSeq:{blue:0,red:0},updatedAt:Date.now()};
 const before=JSON.stringify(checkpoint);
 for(let i=0;i<30;i++)checkpointFirebasePayload(checkpoint,ready);
 const samples=[];let payload;
 for(let i=0;i<300;i++){const start=performance.now();payload=checkpointFirebasePayload(checkpoint,ready);samples.push(performance.now()-start)}
 if(before!==JSON.stringify(checkpoint))throw Error('Checkpoint mutated');
 samples.sort((a,b)=>a-b);const json=JSON.stringify(payload);
 rows.push({name,artillerySchema:ready,bytes:Buffer.byteLength(json),sha256:createHash('sha256').update(json).digest('hex'),medianMs:samples[150],p95Ms:samples[285]});
}
console.log(JSON.stringify(rows));
`;
try{
 const files={},trials={before:[],after:[]};
 for(const label of ['before','after']){
  const plugins=label==='before'?[{name:'baseline-checkpoint-adapter',setup(b){b.onLoad({filter:/src\/firebase\/checkpointPayload\.ts$/},()=>({contents:execFileSync('git',['show',baseline+':src/firebase/checkpointPayload.ts'],{encoding:'utf8'}),loader:'ts'}))}}]:[];
  files[label]=join(temp,label+'.mjs');
  await build({stdin:{contents:source,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',loader:{'.webp':'file'},plugins,outfile:files[label],logLevel:'silent'});
 }
 for(let round=0;round<3;round++)for(const label of round%2?['after','before']:['before','after'])trials[label].push(JSON.parse(execFileSync(process.execPath,[files[label]],{encoding:'utf8',timeout:60000,maxBuffer:1e6})));
 const result={baseline};
 for(const label of ['before','after'])result[label]=trials[label][0].map((row,i)=>{
  if(!trials[label].every(run=>run[i].sha256===row.sha256))throw Error('Non-deterministic checkpoint');
  return {...row,...Object.fromEntries(['medianMs','p95Ms'].map(key=>[key,trials[label].map(run=>run[i][key]).sort((a,b)=>a-b)[1]]))};
 });
 result.identical=result.before.every((row,i)=>row.sha256===result.after[i].sha256);
 if(!result.identical)process.exitCode=1;
 console.log(JSON.stringify(result,null,2));
}finally{rmSync(temp,{recursive:true,force:true})}
