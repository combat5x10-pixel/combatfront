/** Bounded live smoke check. No player reports or production database are used. */
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs';
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs';
if(!process.argv.includes('--live')||!process.env.OPENAI_API_KEY)throw new Error('Use --live with a server-side OPENAI_API_KEY');
const sqlite=new DatabaseSync(':memory:');
for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+f,'utf8'));
const DB={prepare(sql){let args=[];return {bind(...a){args=a;return this},async run(){const r=sqlite.prepare(sql).run(...args);return {meta:{changes:r.changes}}},async first(){return sqlite.prepare(sql).get(...args)??null},async all(){return {results:sqlite.prepare(sql).all(...args)}}}}};
const env={DB,OPENAI_API_KEY:process.env.OPENAI_API_KEY,AI_DAILY_BUDGET_USD:'1'};
const request=new Request('https://game.test/api/brigade/advisor',{method:'POST'}),now=Date.now();
const samples=[
 ['fast-interception',()=>handleEnemyAdvisor({request,env,uid:'verification',now,code:'staff-plan',body:{situation:{mode:'battalion',faction:'enemy',difficulty:'exam',seconds:12,sectors:[{district:0,side:'red',gun:{x:4,y:0,hp:9},own:[{x:4,y:2,troops:40},{x:1,y:4,troops:20}],visible:[{x:0,y:5,troops:35}],danger:15,candidates:[{district:0,posture:'support',axis:0,depth:4,score:70,travelCells:3,opposition:35,support:20},{district:0,posture:'attack',axis:8,depth:11,score:-30,travelCells:12,opposition:0,support:0}]}]}}}),r=>r.plans.some(p=>p.axis<=2&&['hold','support'].includes(p.posture))],
 ['staff-executable-order',()=>handleBrigadeAdvisor({request,env,uid:'verification',now:now+2000,code:'advisor',url:new URL(request.url),context:JSON.parse(readFileSync('server/advisor-context.json','utf8')),body:{thread:'group',version:0,history:[],text:'Всем комбатам: займите 80% клеток рядов 10 и 11 отрядами по 7–15 бойцов. Решения каждые 0,7 секунды. Не отменяйте задачу при нехватке сил: начните выполнимую часть. Рассчитайте минимальную численность и объясните, что сможете сделать со 100 бойцами.'}}),r=>Object.values(r.profile.operations??{}).length===9&&r.profile.group.decisionMs===700&&Object.values(r.profile.operations).every(p=>JSON.stringify(p.rows)==='[9,10]'&&p.squadMin===7&&p.squadMax===15&&p.coveragePercent===80)&&r.accepted.length>0],
];
const results=await Promise.all(samples.map(async([name,run,check])=>{const start=Date.now();try{const r=await run();return {name,passed:check(r),ms:Date.now()-start,ai:r.ai,replies:r.replies,plans:r.plans,accepted:r.accepted}}catch(e){return {name,passed:false,ms:Date.now()-start,status:e.status,error:e.message}}}));
const report={at:new Date().toISOString(),results,budget:sqlite.prepare('SELECT * FROM ai_daily_budget').all()};
const output=process.argv.find(x=>x.startsWith('--output='))?.slice(9);if(output)writeFileSync(output,JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
if(results.some(r=>!r.passed))process.exitCode=1;
