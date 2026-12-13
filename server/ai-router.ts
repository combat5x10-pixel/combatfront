import {gameLanguageInstructions} from '../shared/language.mjs';
import {readAIResponse} from './ai-stream.mjs';
import {hasAiAccount,reserveAccountAI,settleAccountAI,type AiBudgetMetadata,type AiReservation,type AiSettlementMetadata,type AiUsage} from './ai-account-budget';
import type {D1Database,Fetcher,StatusError} from './worker-types';
export {withAiAccount} from './ai-account-budget';

export type AiModel='gpt-6-luna'|'gpt-6.1-sol'|'gpt-5.4-mini';
export type AiTier='fast'|'reasoning';
export type AiTask='dialogue'|'plan'|(string&{});
/** Environment fields read by the router; account scopes travel as symbols. */
export interface AiRouterEnv {DB:D1Database;OPENAI_API_KEY?:unknown;OPENAI_MODEL?:unknown;OPENAI_FAST_MODEL?:unknown;OPENAI_REASONING_MODEL?:unknown;AI_DAILY_BUDGET_USD?:unknown;[key:string]:unknown}
export interface AiMessage {role:string;content:string}
export interface AiCallMeta {model:AiModel;tier:AiTier;latencyMs:number;inputTokens:number|null;outputTokens:number|null;estimatedUsd:number}
export interface AiCallOptions {env:AiRouterEnv;fetcher?:Fetcher;input:AiMessage[];schema:unknown;name?:string;maxTokens?:number;onDraft?:(draft:unknown)=>void;task?:AiTask;text?:string;report?:boolean;now?:number;timeoutMs?:number;deadline?:number}
interface ProviderUsage {input_tokens?:number;output_tokens?:number;input_tokens_details?:{cache_write_tokens?:number}}
interface ProviderResponse {id?:string;status?:string;usage?:ProviderUsage;incomplete_details?:{reason?:string};output?:Array<{type?:string;content?:Array<{type?:string;text?:string}>}>;output_text?:string}

// Standard short-context prices, USD / million tokens (2026-10-01).
// Never enable an unpriced model: reservations must cover its worst-case cost.
export const AI_MODELS:Record<AiModel,{input:number;output:number;effort:'low'}> = {
 'gpt-6-luna':{input:.1,output:.5,effort:'low'},
 'gpt-6.1-sol':{input:2,output:10,effort:'low'},
 'gpt-5.4-mini':{input:.75,output:4.5,effort:'low'},
};
const aiUnavailable=new Map<string,number>();
const aiError=(status:number,message:string):StatusError=>Object.assign(new Error(message),{status});
export function aiRoute({task='dialogue',text='',report=false}:{task?:AiTask;text?:string;report?:boolean}={}):AiTier {
 if(task==='plan')return 'fast';
 return report||/(?:план|тактик|стратег|почему|ошиб|поражен|поражён|проигр|разбор|разбери|сравни|вывод|опыт|науч|научи|рассчит|расчет|расчёт|обход|прорыв|ряда|рядов|квадрат|чому|помил|пораз|програш|розбір|розбери|порівн|виснов|досвід|навчи|розрах|обхід|прорив|plan|tactic|strateg|why|mistake|defeat|loss|review|analyse|analyze|compar|conclusion|learn|train|calculat|flank|breakthrough)/i.test(text)?'reasoning':'fast';
}
export function aiCost(model:AiModel,input:number,output:number):number{const p=AI_MODELS[model];return Math.ceil(Math.max(0,input)*p.input+Math.max(0,output)*p.output)}
export function aiModelFor(env:Record<string,unknown>,tier:AiTier):AiModel{const name=env[tier==='reasoning'?'OPENAI_REASONING_MODEL':'OPENAI_FAST_MODEL']||env.OPENAI_MODEL||(tier==='reasoning'?'gpt-6.1-sol':'gpt-6-luna');return typeof name==='string'&&Object.hasOwn(AI_MODELS,name)?name as AiModel:(tier==='reasoning'?'gpt-6.1-sol':'gpt-6-luna')}

/** Keep complete recent messages; trim older conversation rather than truncating JSON. */
export function aiTerrain(maps:Array<{cells:any[];closedEdges:any[];crossings:any[];spawns:Record<string,any>;[key:string]:unknown}>){return maps.map(({cells,closedEdges,crossings,spawns,...m})=>({...m,
 spawns:Object.fromEntries(Object.entries(spawns).map(([side,s])=>[side,{bases:s.bases,artillery:s.artillery}])),
 edgeLegend:'closedEdges: [from,to]; crossings: [from,to,name,forwardSpeed,reverseSpeed,exposure]',
 closedEdges:closedEdges.map(e=>[e.a.reference,e.b.reference]),crossings:crossings.map(e=>[e.a.reference,e.b.reference,e.name,e.forwardSpeed,e.reverseSpeed,e.exposure]),
 cellLegend:['reference','passable','elevation','speed','protection','artilleryProtection','observation','communications'],
 cells:cells.map(c=>[c.reference,c.passable?1:0,c.elevation,c.speed,c.protection,c.artilleryProtection,c.observation,c.communications])
}))}
export function aiHistory(history:Array<{role:string;text:string}>,maxChars=14000):AiMessage[]{
 const picked:AiMessage[]=[];let size=0;
 for(const m of [...history].reverse()) {if(size+m.text.length>maxChars)break;picked.push({role:m.role,content:m.text});size+=m.text.length}
 return picked.reverse();
}

/** Bounded evidence, explicitly marked when shortened. Full reports stay in the archive. */
export function aiEvidence(value:any):any{
 if(!value)return value;
 const visit=(v:unknown,key='',depth=0):any=>{
  if(typeof v==='string')return v.length>2200?v.slice(0,2200)+' [фрагмент сокращён]':v;
  if(Array.isArray(v)){
   const limit=/cells|terrain|allPoints|commands/i.test(key)?200:/timeline|events|episodes|moments/i.test(key)?32:/sectors|districts|officers/i.test(key)?9:16;
   const chosen=v.length<=limit?v:[...v.slice(0,Math.ceil(limit/2)),{omitted:v.length-limit},...v.slice(-Math.floor(limit/2))];
   return chosen.map(x=>visit(x,key,depth+1));
  }
  if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).filter(([k])=>!['frames','rawFrames','replay','snapshot','recording'].includes(k)).map(([k,x])=>[k,visit(x,k,depth+1)]));
  return v;
 };
 return {...visit(value),evidenceNote:'Длинные списки содержат начало и конец; omitted обозначает пропуск. Не выдавай отсутствие события в сокращённом контексте за доказательство его отсутствия в бою.'};
}

export async function aiReserve(env:AiRouterEnv,day:number,amount:number,reservationId?:string,metadata?:AiBudgetMetadata):Promise<AiReservation|undefined>{
 if(hasAiAccount(env))return reserveAccountAI(env,day,amount,reservationId,metadata);
 const dollars=Number(env.AI_DAILY_BUDGET_USD??1),limit=Math.round(Math.max(0,Math.min(100,Number.isFinite(dollars)?dollars:1))*1e6);
 if(amount>limit)throw aiError(429,'Достигнут бюджет ИИ на сегодня. Сохранённые приказы и локальное управление продолжают работать.');
 const r=await env.DB.prepare('INSERT INTO ai_daily_budget(day,reserved,spent,requests,input_tokens,output_tokens) VALUES (?,?,0,1,0,0) ON CONFLICT(day) DO UPDATE SET reserved=reserved+excluded.reserved,requests=requests+1 WHERE spent+reserved+excluded.reserved<=?').bind(day,amount,limit).run();
 if(!r.meta?.changes)throw aiError(429,'Достигнут бюджет ИИ на сегодня. Сохранённые приказы и локальное управление продолжают работать.');
 return undefined;
}
export async function aiSettle(env:AiRouterEnv,day:number,reserved:number,spent:number,usage:AiUsage={},reservation?:{id?:string},metadata?:AiSettlementMetadata):Promise<void>{
 if(hasAiAccount(env))return settleAccountAI(env,day,reserved,spent,usage,reservation,metadata);
 await env.DB.prepare('UPDATE ai_daily_budget SET reserved=MAX(0,reserved-?),spent=spent+?,input_tokens=input_tokens+?,output_tokens=output_tokens+? WHERE day=?').bind(reserved,spent,usage.input_tokens??0,usage.output_tokens??0,day).run();
}

/** One model per task. Fall back only on unavailable model, never replay a streamed turn. */
export async function callGameAI({env,fetcher=fetch,input,schema,name,maxTokens=4000,onDraft,task='dialogue',text='',report=false,now=Date.now(),timeoutMs,deadline:workDeadline}:AiCallOptions):Promise<{result:any;meta:AiCallMeta}>{
 // One request-local contract covers dialogue, streamed drafts and every archive turn.
 input=[...input,{role:'system',content:gameLanguageInstructions(env)}];
 const tier=aiRoute({task,text,report}),preferred=aiModelFor(env,tier);
 const candidates=[...new Set([preferred,aiModelFor(env,'fast'),'gpt-5.4-mini' as AiModel])].filter(m=>(aiUnavailable.get(m)??0)<now);
 const day=Math.floor(now/86400000),start=Date.now();
 const deadline=Math.min(start+Math.max(1,Math.floor(Math.min(task==='plan'?16000:90000,Number.isFinite(timeoutMs)?timeoutMs as number:90000))),workDeadline??Infinity);
 const timeoutError=()=>Object.assign(aiError(503,'Штаб не ответил вовремя. Локальные решения и сохранённые приказы продолжают действовать.'),{code:'AI_WORK_DEADLINE'});
 if(!Number.isFinite(deadline)||Date.now()>=deadline)throw timeoutError();
 // Byte count is a conservative input-token bound, including schema/protocol overhead.
 const inputBound=new TextEncoder().encode(JSON.stringify({input,schema})).length+1024;
 if(inputBound>220000){
  console.warn(JSON.stringify({event:'game_ai_context_overflow',task,name,inputBytes:inputBound,limitBytes:220000,messages:input.length}));
  throw Object.assign(aiError(413,'Не удалось подготовить разбор: превышен размер рабочего контекста. Сообщение и запись боя сохранены.'),{code:'AI_CONTEXT_TOO_LARGE'});
 }
 for(const model of candidates){
  if(Date.now()>=deadline)throw timeoutError();
  const cap=Math.min(maxTokens,task==='plan'?1800:tier==='fast'?3200:6000),reserved=aiCost(model,inputBound,cap);
  let reservation:AiReservation|undefined;
  try{reservation=await aiReserve(env,day,reserved,undefined,{model,inputPrice:AI_MODELS[model].input,outputPrice:AI_MODELS[model].output,task:name??task})}catch(e){if((e as StatusError).status===429&&model!==candidates.at(-1))continue;throw e}
  if(reservation?.acquired===false)throw aiError(409,'Запрос ИИ уже выполняется');
  let spent=0,usage:ProviderUsage={},response:Response,providerResponseId:string|undefined,chargeKind='not_charged';
  try{
   if(Date.now()>=deadline)throw timeoutError();
   spent=reserved;chargeKind='conservative';
   response=await fetcher('https://api.openai.com/v1/responses',{method:'POST',headers:{authorization:`Bearer ${env.OPENAI_API_KEY}`,'content-type':'application/json'},body:JSON.stringify({model,store:false,...(onDraft?{stream:true}:{}),input,max_output_tokens:cap,reasoning:{effort:task==='plan'&&model==='gpt-6-luna'?'none':AI_MODELS[model].effort},text:{format:{type:'json_schema',name,strict:true,schema}}}),signal:AbortSignal.timeout(Math.max(1,deadline-Date.now()))});
   if(!response.ok){
    spent=0;chargeKind='not_charged';
    let code='';try{code=((await response.json()) as {error?:{code?:string}})?.error?.code??''}catch{}
    if(response.status===404||code==='model_not_found'||code==='unsupported_model'){aiUnavailable.set(model,now+15*60000);continue}
    throw aiError(503,'Штаб временно не на связи. Действующий план продолжает выполняться.');
   }
   const raw:ProviderResponse=await readAIResponse(response,onDraft);usage=raw.usage??{};providerResponseId=raw.id;
   if(typeof usage.input_tokens==='number'&&Number.isFinite(usage.input_tokens)&&typeof usage.output_tokens==='number'&&Number.isFinite(usage.output_tokens)){spent=aiCost(model,usage.input_tokens+(usage.input_tokens_details?.cache_write_tokens??0)*.25,usage.output_tokens);chargeKind='usage'}
   if(Date.now()>=deadline)throw timeoutError();
   if(raw.status&&raw.status!=='completed'){
    console.warn(JSON.stringify({event:'game_ai_incomplete',task,model,status:raw.status,reason:raw.incomplete_details?.reason??null,inputTokens:usage.input_tokens??null,outputTokens:usage.output_tokens??null,cap}));
    throw aiError(502,'Ответ штаба не завершён. Приказы не изменены.');
   }
   const output=raw.output?.flatMap(o=>o.content??[]).filter(c=>c.type==='output_text').map(c=>c.text??'').join('')||raw.output_text;
   let result:any;try{result=JSON.parse(output as string);if(!result||typeof result!=='object'||Array.isArray(result))throw new Error('not an object')}catch{
    console.warn(JSON.stringify({event:'game_ai_invalid_json',task,model,status:raw.status??null,outputBytes:typeof output==='string'?output.length:0,outputTypes:raw.output?.map(o=>o.type),inputTokens:usage.input_tokens??null,outputTokens:usage.output_tokens??null,cap}));
    throw aiError(502,'Не удалось прочитать ответ штаба. Приказы не изменены.');
   }
   const meta:AiCallMeta={model,tier,latencyMs:Date.now()-start,inputTokens:usage.input_tokens??null,outputTokens:usage.output_tokens??null,estimatedUsd:spent/1e6};
   console.info(JSON.stringify({event:'game_ai',task,name,inputBytes:inputBound,...meta}));
   return {result,meta};
  }catch(caught){const e=caught as StatusError|undefined;if(e?.status)throw e;if(Date.now()>=deadline||e?.name==='TimeoutError'||e?.name==='AbortError')throw timeoutError();throw aiError(503,'Штаб не ответил вовремя. Локальные решения и сохранённые приказы продолжают действовать.')}
  finally{
   // A failed accounting write must not erase an already generated answer.
   // Keep the conservative reservation charged until accounting is available.
   try{await aiSettle(env,day,reserved,spent,usage,reservation,{providerResponseId,chargeKind,model})}catch{console.error(JSON.stringify({event:'game_ai_budget_settle_failed',day,model,reserved,spent}))}
  }
 }
 throw aiError(503,'Модели штаба временно недоступны. Локальное управление продолжает работать.');
}
