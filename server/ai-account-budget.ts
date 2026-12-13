// Only authenticated server dispatch creates this scope. A JSON body or a
// similarly named environment variable cannot choose another player's budget.
import type {D1Database,StatusError} from './worker-types';

const accountScope:unique symbol=Symbol('authenticated-ai-account');
const trialScope:unique symbol=Symbol('authenticated-ai-trial');
export interface AiTrialScope {readonly trialId:string;readonly quantumId:string}
/** Worker environment as seen by the AI budget. Scopes are symbol keys that
 * only withAiAccount/withAiTrial can set. */
export interface AiEnv {
 DB:D1Database;
 AI_DAILY_BUDGET_USD?:unknown;
 AI_ACCOUNT_DAILY_BUDGET_USD?:unknown;
 [key:string]:unknown;
 [accountScope]?:string;
 [trialScope]?:AiTrialScope;
}
export interface AiReservation {id:string;acquired:boolean}
export interface AiBudgetMetadata {model?:unknown;task?:unknown;inputPrice?:unknown;outputPrice?:unknown}
export interface AiSettlementMetadata {providerResponseId?:unknown;chargeKind?:unknown;model?:unknown}
export interface AiUsage {input_tokens?:unknown;output_tokens?:unknown}
const failure=(status:number,message:string):StatusError=>Object.assign(new Error(message),{status});
const exhausted=()=>failure(429,'Достигнут бюджет ИИ на сегодня. Сохранённые приказы и локальное управление продолжают работать.');
export function withAiAccount<Env extends object>(env:Env,uid:unknown):Env&{[accountScope]:string}{
 if(typeof uid!=='string'||!uid||uid.length>256)throw failure(401,'Войдите в аккаунт');
 return {...env,[accountScope]:uid};
}
export const hasAiAccount=(env:unknown):env is AiEnv&{[accountScope]:string}=>typeof (env as AiEnv|undefined)?.[accountScope]==='string';
/** Construct only after scheduler authentication and a durable quantum claim.
 * String fields from JSON or environment configuration never establish scope. */
export function withAiTrial<Env extends object>(env:Env,{trialId,quantumId}:{trialId?:unknown;quantumId?:unknown}={}):Env&{[trialScope]:AiTrialScope}{
 if(!hasAiAccount(env))throw failure(401,'Войдите в аккаунт');
 if([trialId,quantumId].some(value=>typeof value!=='string'||!value||value.length>256))throw failure(400,'Неверный запуск Академии');
 return {...env,[trialScope]:Object.freeze({trialId:trialId as string,quantumId:quantumId as string})};
}
const dollars=(value:unknown,fallback:number)=>Math.round(Math.max(0,Math.min(100,Number.isFinite(Number(value??fallback))?Number(value??fallback):fallback))*1e6);
const safeText=(value:unknown,limit=160)=>typeof value==='string'&&value.length<=limit?value:null;
const safePrice=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;

/** D1 batch commits the reservation and BOTH counters together. A failed or
 * repeated reservation cannot consume either budget twice. All amounts are
 * integer millionths of a dollar; a failed paid call is settled conservatively. */
export async function reserveAccountAI(env:AiEnv,day:number,amount:number,id:string=crypto.randomUUID(),metadata:AiBudgetMetadata={}):Promise<AiReservation>{
 if(!Number.isSafeInteger(day)||!Number.isSafeInteger(amount)||amount<0||typeof id!=='string'||!id)throw failure(400,'Неверный резерв бюджета ИИ');
 const uid=env[accountScope],trial=env[trialScope],now=Date.now(),globalLimit=dollars(env.AI_DAILY_BUDGET_USD,1),accountLimit=Math.min(globalLimit,dollars(env.AI_ACCOUNT_DAILY_BUDGET_USD,.25));
 if(!hasAiAccount(env))throw failure(401,'Войдите в аккаунт');
 if(amount>accountLimit)throw exhausted();
 const trialId=trial?.trialId??null,quantumId=trial?.quantumId??null;
 const db=env.DB,held="SELECT 1 FROM ai_budget_reservations WHERE id=? AND uid=? AND day=? AND amount=? AND status='pending' AND trial_id IS ? AND quantum_id IS ?";
 const identity=[id,uid,day,amount,trialId,quantumId];
 const trialGuard=trial?" AND EXISTS(SELECT 1 FROM institution_scheduler_trials WHERE id=? AND uid=? AND status='active' AND started_at<=? AND expires_at>? AND expires_at-started_at<=86400000 AND cap_microusd BETWEEN 0 AND 250000 AND spent+reserved+?<=cap_microusd) AND EXISTS(SELECT 1 FROM institution_scheduler_quanta WHERE id=? AND trial_id=? AND uid=? AND status='running' AND lease_until>?)":"";
 const statements=[
  db.prepare('INSERT OR IGNORE INTO ai_daily_budget(day,reserved,spent,requests,input_tokens,output_tokens) VALUES (?,0,0,0,0,0)').bind(day),
  db.prepare('INSERT OR IGNORE INTO ai_account_daily_budget(uid,day,reserved,spent,requests,input_tokens,output_tokens) VALUES (?,?,0,0,0,0,0)').bind(uid,day),
  db.prepare("INSERT INTO ai_budget_reservations(id,uid,day,amount,status,trial_id,quantum_id,model,task,input_price,output_price,created_at) SELECT ?,?,?,?,'pending',?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ai_daily_budget WHERE day=? AND spent+reserved+?<=?) AND EXISTS(SELECT 1 FROM ai_account_daily_budget WHERE uid=? AND day=? AND spent+reserved+?<=?)"+trialGuard+" ON CONFLICT(id) DO NOTHING").bind(id,uid,day,amount,trialId,quantumId,safeText(metadata.model),safeText(metadata.task),safePrice(metadata.inputPrice),safePrice(metadata.outputPrice),now,day,amount,globalLimit,uid,day,amount,accountLimit,...(trial?[trialId,uid,now,now,amount,quantumId,trialId,uid,now]:[])),
  db.prepare(`UPDATE ai_daily_budget SET reserved=reserved+?,requests=requests+1 WHERE day=? AND EXISTS(${held})`).bind(amount,day,...identity),
  db.prepare(`UPDATE ai_account_daily_budget SET reserved=reserved+?,requests=requests+1 WHERE uid=? AND day=? AND EXISTS(${held})`).bind(amount,uid,day,...identity),
 ];
 if(trial)statements.push(db.prepare(`UPDATE institution_scheduler_trials SET reserved=reserved+? WHERE id=? AND uid=? AND EXISTS(${held})`).bind(amount,trialId,uid,...identity));
 statements.push(db.prepare(`UPDATE ai_budget_reservations SET status='held' WHERE id=? AND uid=? AND day=? AND amount=? AND status='pending' AND trial_id IS ? AND quantum_id IS ?`).bind(...identity));
 const results=await db.batch(statements);
 if(!results[2].meta?.changes){
  const previous=await db.prepare('SELECT uid,day,amount,status,trial_id,quantum_id FROM ai_budget_reservations WHERE id=?').bind(id).first<{uid:string;day:number;amount:number;status:string;trial_id:string|null;quantum_id:string|null}>();
  if(previous&&previous.uid===uid&&previous.day===day&&previous.amount===amount&&previous.status==='held'&&previous.trial_id===trialId&&previous.quantum_id===quantumId)return {id,acquired:false};
  if(previous)throw failure(409,'Резерв бюджета ИИ уже завершён или не соответствует запросу');
  throw exhausted();
 }
 return {id,acquired:true};
}

/** Token-fenced, atomic settlement is safe to retry after an uncertain write. */
export async function settleAccountAI(env:AiEnv,day:number,reserved:number,spent:number,usage:AiUsage,reservation:{id?:string}|undefined,metadata:AiSettlementMetadata={}):Promise<void>{
 const uid=env[accountScope],trial=env[trialScope];
 if(!reservation?.id||!Number.isSafeInteger(spent)||spent<0)throw failure(400,'Неверное подтверждение бюджета ИИ');
 const count=(value:unknown)=>Number.isSafeInteger(value)&&(value as number)>=0?value as number:0;
 const input=count(usage.input_tokens),output=count(usage.output_tokens);
 const trialId=trial?.trialId??null,quantumId=trial?.quantumId??null;
 const held="SELECT 1 FROM ai_budget_reservations WHERE id=? AND uid=? AND day=? AND amount=? AND status='held' AND trial_id IS ? AND quantum_id IS ?",identity=[reservation.id,uid,day,reserved,trialId,quantumId];
 const statements=[
  env.DB.prepare(`UPDATE ai_daily_budget SET reserved=MAX(0,reserved-?),spent=spent+?,input_tokens=input_tokens+?,output_tokens=output_tokens+? WHERE day=? AND EXISTS(${held})`).bind(reserved,spent,input,output,day,...identity),
  env.DB.prepare(`UPDATE ai_account_daily_budget SET reserved=MAX(0,reserved-?),spent=spent+?,input_tokens=input_tokens+?,output_tokens=output_tokens+? WHERE uid=? AND day=? AND EXISTS(${held})`).bind(reserved,spent,input,output,uid,day,...identity),
 ];
 // Settlement remains permitted after expiry/lease loss: an already sent paid
 // request must be accounted for. A stale quantum cannot reserve another call.
 if(trial)statements.push(env.DB.prepare(`UPDATE institution_scheduler_trials SET reserved=MAX(0,reserved-?),spent=spent+? WHERE id=? AND uid=? AND EXISTS(${held})`).bind(reserved,spent,trialId,uid,...identity));
 const kind=(['usage','conservative','not_charged'] as unknown[]).includes(metadata.chargeKind)?metadata.chargeKind:'conservative';
 statements.push(env.DB.prepare("UPDATE ai_budget_reservations SET status='settled',spent=?,input_tokens=?,output_tokens=?,provider_response_id=?,charge_kind=?,settled_at=? WHERE id=? AND uid=? AND day=? AND amount=? AND status='held' AND trial_id IS ? AND quantum_id IS ?").bind(spent,input,output,safeText(metadata.providerResponseId,256),kind,Date.now(),...identity));
 await env.DB.batch(statements);
}
