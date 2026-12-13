// Real API verification on a synthetic 40-battle account, never production data.
import {writeFileSync} from 'node:fs';
import {matureAccount} from './ai-fixture.mjs';
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs';
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs';
if(!process.argv.includes('--live')||!process.env.OPENAI_API_KEY)throw new Error('Requires --live and server-side OPENAI_API_KEY');
if(process.env.HTTPS_PROXY){const {EnvHttpProxyAgent,setGlobalDispatcher}=await import('undici');setGlobalDispatcher(new EnvHttpProxyAgent());}
const f=await matureAccount(),request=new Request('https://fixture.test/api/brigade/advisor',{method:'POST'}),env={DB:f.DB,OPENAI_API_KEY:process.env.OPENAI_API_KEY,AI_DAILY_BUDGET_USD:'.35'},results=[];
const selected=(process.argv.find(s=>s.startsWith('--case='))?.slice(7)??'staff,personal,enemy').split(',');
const samples=[
 ['staff',{thread:'group',version:1,history:[],text:'Разберите последний бой: ключевые решения, причины исхода и что изменить. Сейчас только обсуждение, не меняйте настройки.',reportId:f.report.id}],
 ['personal',{thread:'0',version:1,history:[],text:'Принимай решения каждые 0,7 секунды. Остальные установки оставь прежними.'}],
 ['enemy',{mode:'brigade',difficulty:'exam',officer:-1,version:0,apply:false,history:[],text:'Разбери последний бой со стороны противника: почему ты выиграл или проиграл и что стоило изменить?',reportId:f.report.id}],
];
try{for(const [name,body] of samples.filter(([name])=>selected.includes(name))){
 let response,called=false;const fetcher=async(url,init)=>{if(called)throw new Error('Only one provider call per scenario');called=true;const r=await fetch(url,init);response=await r.clone().json();return r};
 try{
  const args={request,env,uid:f.uid,body,now:Date.now(),fetcher};
  const r=name==='enemy'?await handleEnemyAdvisor({...args,code:'enemy-chat'}):await handleBrigadeAdvisor({...args,code:'advisor',url:new URL(request.url),context:f.context});
  const passed=r.replies.length>0&&(name==='personal'?r.profile.personal['0']?.decisionMs===700&&r.profile.group.decisionMs===800&&Object.keys(r.profile.operations).length===9:r.report?.id===f.report.id&&r.accepted.length===0);
  results.push({name,passed,ai:r.ai,replies:r.replies,accepted:r.accepted,response});
 }catch(e){results.push({name,passed:false,error:e.message,status:e.status})}
}}
finally{f.sqlite.close();writeFileSync('.qa-recordings.local',JSON.stringify(results));console.log(JSON.stringify(results.map(({response,...r})=>r),null,2));}
if(results.some(r=>!r.passed))process.exitCode=1;
