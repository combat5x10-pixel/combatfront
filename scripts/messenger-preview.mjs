// Opt-in, synthetic account only. Vite dev middleware is absent from emitted Worker.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {matureAccount} from './ai-fixture.mjs';
import {handleBrigadeRequest} from '../server/brigade.mjs';
import {handleBrigadeAdvisor,validateAdvisorPlans} from '../server/brigade-advisor.mjs';
import {handleEnemyAdvisor} from '../server/enemy-advisor.mjs';
import {handleEnemyReports} from '../server/enemy-reports.mjs';
import {readMessengerArchive,archiveAdvisorConversation} from '../server/messenger-archive.mjs';
export function messengerPreview(){
 let fixture,env,calls=0,providerCalls=0,chatPosts=0,receiptReads=0;const results=[];
 const faults=()=>existsSync('.qa-faults.local')?JSON.parse(readFileSync('.qa-faults.local','utf8')):{};
 const stats=()=>writeFileSync('.qa-transport.local',JSON.stringify({providerCalls,chatPosts,receiptReads}));
 const liveLimit=Math.min(3,Math.max(0,Number(process.env.COMBAT_QA_LIVE_CALLS??(existsSync('.qa-preview.local')?readFileSync('.qa-preview.local','utf8'):'0'))||0));
 return {name:'synthetic-messenger-verification',apply:'serve',enforce:'pre',
  resolveId(id){if(/firebase\/config(?:\.ts)?$/.test(id))return '\0qa-auth';if(id==='/__qa__/entry.ts')return '\0qa-entry'},
  load(id){
   if(id==='\0qa-auth')return `export const auth={currentUser:{uid:'verification-v58',getIdToken:async()=>'synthetic-preview'}};export const db=null;`;
   if(id==='\0qa-entry')return `import {openBrigadeMessenger} from '/src/ui/brigadeMessenger.ts';crypto.randomUUID??=()=> '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>(Number(c)^crypto.getRandomValues(new Uint8Array(1))[0]&15>>Number(c)/4).toString(16));document.body.innerHTML='<div style="position:fixed;z-index:999999;right:6px;bottom:2px;color:#fff;background:#222;font:12px sans-serif">Проверка · синтетические 40 боёв</div>';import('/qa/messenger-performance.ts');openBrigadeMessenger({thread:'group'});`;
  },
  async configureServer(server){
   fixture=await matureAccount();
   // Vite never receives this key in client source or a VITE_* variable.
   if(liveLimit&&process.env.HTTPS_PROXY){const {EnvHttpProxyAgent,setGlobalDispatcher}=await import('undici');setGlobalDispatcher(new EnvHttpProxyAgent());}
   const key=liveLimit?readFileSync('.env.local','utf8').match(/^OPENAI_API_KEY\s*=\s*['"]?([^\s'"\n]+)/m)?.[1]:null;
   writeFileSync('.qa-diagnostics.local',JSON.stringify({liveLimit,keyPresent:!!key,proxyPresent:!!process.env.HTTPS_PROXY}));
   env={DB:fixture.DB,OPENAI_API_KEY:key||'synthetic-fixture',AI_DAILY_BUDGET_USD:'.35'};
   const fetcher=async(url,init)=>{
    providerCalls++;stats();
    const request=JSON.parse(init.body),start=Date.now();
    if(!liveLimit){
     if(existsSync('.qa-durable-response.local')){
      const recorded=JSON.parse(readFileSync('.qa-durable-response.local','utf8')),text=recorded.output[0].content[0].text,encoder=new TextEncoder(),fault=faults();let position=0,completed=false;
      return new Response(new ReadableStream({async pull(controller){if(completed)return new Promise(()=>{});await new Promise(r=>setTimeout(r,fault.delayMs??200));if(position<text.length){const delta=text.slice(position,position+=180);controller.enqueue(encoder.encode('data: '+JSON.stringify({type:'response.output_text.delta',delta})+'\n\n'));}else{completed=true;controller.enqueue(encoder.encode('data: '+JSON.stringify({type:'response.completed',response:recorded})+'\n\n'));if(!fault.providerNoEof)controller.close();}}}),{headers:{'content-type':'text/event-stream'}});
     }
     const records=existsSync('.qa-recordings.local')?JSON.parse(readFileSync('.qa-recordings.local','utf8')):[];
     const name=request.text.format.name==='enemy_dialogue'?'enemy':request.input.at(-1).content.includes('0,7')?'personal':'staff';
     const recorded=records.find(r=>r.name===name)?.response;
     return Response.json(recorded?{...recorded,usage:{input_tokens:0,output_tokens:0}}:{status:'completed',usage:{input_tokens:0,output_tokens:0},output:[{content:[{type:'output_text',text:JSON.stringify({replies:[{officer:'Верес',text:'Тестовая связность: отчёт получен. Это синтетический ответ, не вызов модели.',cells:[]}],orders:[],changes:[]})}]}]});
    }
    if(calls++>=liveLimit)throw new Error('Verification live call limit reached');
    let response;try{response=await fetch(url,init)}catch(e){results.push({error:e.message,cause:e.cause?.code,ms:Date.now()-start});writeFileSync('.qa-results.local',JSON.stringify(results,null,2));throw e;}
    // Clone is consumed server-side only; the normal stream still reaches the UI.
    const {readAIResponse}=await import('../server/ai-stream.mjs');
    void readAIResponse(response.clone()).then(data=>{results.push({model:request.model,inputBytes:Buffer.byteLength(JSON.stringify(request.input)),ms:Date.now()-start,status:response.status,usage:data.usage,output:data.output});writeFileSync('.qa-results.local',JSON.stringify(results,null,2))}).catch(e=>{results.push({error:e.message});writeFileSync('.qa-results.local',JSON.stringify(results,null,2))});
    return response;
   };
   server.middlewares.use(async(req,res,next)=>{
    if(req.url==='/'||req.url==='/index.html'){res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>КОМБАТ · проверка мессенджера</title><style>body{margin:0;background:#041317;color:#e5f1f4;font-family:Arial}*{box-sizing:border-box}button,input,textarea,select{font:inherit}</style></head><body><script type="module" src="/__qa__/entry.ts"></script></body></html>');return}
    if(!req.url?.startsWith('/api/brigade/'))return next();
    if(req.method==='POST'&&/\/(advisor|enemy-chat)$/.test(req.url))chatPosts++;
    if(req.method==='GET'&&req.url.includes('requestId='))receiptReads++;
    stats();
    try{
     const chunks=[];for await(const c of req)chunks.push(c);
     const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})});
     const response=await handleBrigadeRequest(request,env,{verifyPlayer:async(token)=>{if(token!=='synthetic-preview')throw new Error('Synthetic account only');return {uid:fixture.uid}},advisor:handleBrigadeAdvisor,enemy:handleEnemyAdvisor,enemyReports:handleEnemyReports,advisorContext:fixture.context,validateBriefing:validateAdvisorPlans,archive:readMessengerArchive,archiveConversation:archiveAdvisorConversation,fetcher});
     res.writeHead(response.status,Object.fromEntries(response.headers));
     if(faults().dropTerminal&&req.method==='POST'&&response.headers.get('content-type')?.includes('ndjson')){
      const reader=response.body.getReader(),decoder=new TextDecoder();
      void(async()=>{while(true){const {done,value}=await reader.read();if(done)break;const text=decoder.decode(value);if(!text.includes('"type":"result"'))res.write(value);} /* Simulate a proxy that drops the receipt and never sends EOF. */})();
     }else if(existsSync('.qa-drop.local')&&req.method==='POST'&&response.headers.get('content-type')?.includes('ndjson')){
      const reader=response.body.getReader();let chunks=0;
      void(async()=>{while(true){const {done,value}=await reader.read();if(done)break;if(chunks++<3)res.write(value);else if(!res.writableEnded)res.end();}if(!res.writableEnded)res.end();})();
     }else Readable.fromWeb(response.body).pipe(res);
    }catch(e){res.statusCode=500;res.end(JSON.stringify({error:e.message}))}
   });
  }
 };
}
