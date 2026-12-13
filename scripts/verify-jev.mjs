// Opt-in live verification. Bundle with esbuild like the tests; supply the key
// only through TYPESAFE_API_KEY or hidden stdin (--stdin-secret), never argv.
import {createInterface} from 'node:readline';
import {writeFileSync} from 'node:fs';
import {matureAccount} from './ai-fixture.mjs';
import {selectStaffPlan} from '../server/staff-selector.mjs';
import {readCommanderMemory} from '../server/commander-memory.mjs';
import {enemyObservation} from '../src/game/enemy/planner';
import {enemyDefaults} from '../src/core/enemy-ai';
import {createBrigade} from '../src/game/brigade/model';
import {initGameState} from '../src/core/mechanics/mechanic1/init';
import {createMatchConfig} from '../src/core/match';
if(!process.argv.includes('--live'))throw new Error('Requires explicit --live');
let key=process.env.TYPESAFE_API_KEY;
if(process.argv.includes('--stdin-secret')){
 console.log('Ready for secret input');
 const rl=createInterface({input:process.stdin});key=await new Promise(resolve=>rl.once('line',resolve));rl.close();
}
if(!key)throw new Error('Missing server-side key');
if(process.env.HTTPS_PROXY){const {EnvHttpProxyAgent,setGlobalDispatcher}=await import('undici');setGlobalDispatcher(new EnvHttpProxyAgent());}
const f=await matureAccount(),s=createBrigade({count:9,seed:57,difficulty:'exam',officers:'ai'}),g=initGameState('blue',{match:createMatchConfig('flat-v1','blue',57)});
const cases=[
 {name:'enemy-battalion',mode:'battalion',faction:'enemy',sectors:[enemyObservation(g,0,enemyDefaults('exam'))]},
 {name:'enemy-brigade',mode:'brigade',faction:'enemy',sectors:s.sectors.map((sec,i)=>({...enemyObservation(sec.game,i,enemyDefaults('exam')),orders:sec.orders.red,operation:sec.operations?.red}))},
 {name:'friendly-brigade',mode:'brigade',faction:'friendly',sectors:s.sectors.map((sec,i)=>({...enemyObservation(sec.game,i,enemyDefaults('exam'),'blue'),orders:sec.orders.blue,operation:sec.operations?.blue}))},
],results=[];
try{for(const {name,...situation} of cases){
 let calls=0,status,answers;const start=Date.now();
 const result=await selectStaffPlan({env:{DB:f.DB,TYPESAFE_API_KEY:key,AI_DAILY_BUDGET_USD:'.02'},situation:{...situation,seconds:3,difficulty:'exam'},memory:await readCommanderMemory(f.DB,f.uid,situation.mode,situation.faction),fetcher:async(url,init)=>{
  if(++calls>1)throw new Error('No automatic provider retries');
  const r=await fetch(url,init);status=r.status;answers=(await r.clone().json()).answers;return r;
 }});
 const passed=result.ai.tier==='selector'&&result.plans.length+(result.ai.uncertainDistricts??0)===situation.sectors.length;
 const record={name,passed,status,calls,latencyMs:Date.now()-start,answers,ai:result.ai,plans:result.plans};results.push(record);console.log(JSON.stringify(record));
 if(!passed)break;
}}finally{
 f.sqlite.close();writeFileSync('/tmp/combat-jev-live.json',JSON.stringify({synthetic:true,cases:results},null,2));
}
process.exit(results.length===cases.length&&results.every(r=>r.passed)?0:1);
