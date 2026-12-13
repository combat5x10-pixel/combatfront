// One opt-in real streamed request using a synthetic account; never logs keys.
import {readFileSync,writeFileSync} from 'node:fs';
import {matureAccount} from './ai-fixture.mjs';
import {handleBrigadeRequest} from '../server/brigade.mjs';
import {handleBrigadeAdvisor} from '../server/brigade-advisor.mjs';
import {readMessengerArchive,archiveAdvisorConversation} from '../server/messenger-archive.mjs';
if(!process.argv.includes('--live'))throw new Error('Requires --live');
const key=process.env.OPENAI_API_KEY??readFileSync('.env.local','utf8').match(/^OPENAI_API_KEY\s*=\s*['"]?([^\s'"\n]+)/m)?.[1];
if(!key)throw new Error('Missing key');
if(process.env.HTTPS_PROXY){const {EnvHttpProxyAgent,setGlobalDispatcher}=await import('undici');setGlobalDispatcher(new EnvHttpProxyAgent());}
const f=await matureAccount(),requestId=crypto.randomUUID(),session=crypto.randomUUID();let calls=0,drafts=0,task;
const env={DB:f.DB,OPENAI_API_KEY:key,AI_DAILY_BUDGET_USD:'.35'};
const body={stream:true,thread:'group',text:'Комбаты районов обороны, доложите каждый свой план на бой: дебют, завязка, развязка. Как видите? Сейчас только обсуждаем, установки не меняйте.',version:1,history:[],archive:{session,requestId}};
try{
 const response=await handleBrigadeRequest(new Request('https://fixture.test/api/brigade/advisor',{method:'POST',headers:{authorization:'Bearer synthetic-verification'},body:JSON.stringify(body)}),env,{verifyPlayer:async()=>({uid:f.uid}),advisor:handleBrigadeAdvisor,advisorContext:f.context,archive:readMessengerArchive,archiveConversation:archiveAdvisorConversation,waitUntil:p=>task=p,fetcher:async(url,init)=>{if(++calls>1)throw new Error('No extra paid calls');return fetch(url,init)}});
 const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',result;
 while(true){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let end;while((end=buffer.indexOf('\n'))>=0){const event=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);if(event.type==='draft'){drafts++;const stored=await readMessengerArchive({db:f.DB,uid:f.uid,url:new URL('https://fixture.test/?'+new URLSearchParams({thread:'brigade:group',requestId}))});if(!stored.draft.length)throw new Error('Displayed before durable save');}if(event.type==='result')result=event.result;if(event.type==='error')throw new Error(event.error);}}
 await task;
 if(!result||result.replies.length!==9||result.accepted.length||!drafts)throw new Error('Expected nine streamed replies with no changed orders');
 const restored=await readMessengerArchive({db:f.DB,uid:f.uid,url:new URL('https://fixture.test/?'+new URLSearchParams({thread:'brigade:group',requestId}))});
 if(restored.state!=='complete'||JSON.stringify(restored.result)!==JSON.stringify(result))throw new Error('Recovery differs from final response');
 const record={synthetic:true,calls,drafts,ai:result.ai,replies:result.replies,recovered:true,accepted:result.accepted};
 writeFileSync('/tmp/combat-v61-live.json',JSON.stringify(record,null,2));
 writeFileSync('.qa-durable-response.local',JSON.stringify({status:'completed',usage:{input_tokens:0,output_tokens:0},output:[{content:[{type:'output_text',text:JSON.stringify({replies:result.replies,orders:[]})}]}]}));
 console.log(JSON.stringify({passed:true,calls,drafts,replyCount:result.replies.length,ai:result.ai,recovered:true}));
}finally{await task;f.sqlite.close();}
