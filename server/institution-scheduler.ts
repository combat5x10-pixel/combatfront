/** A scheduler is a wake-up source only. The existing Academy runner remains
 * responsible for account/global admission, pauses, checkpoints and coaching.
 * No endpoint initializes a season or changes the player's work settings. */
const HOUR=3600000,DAY=24*HOUR,MINUTE=60000,LEASE_MS=120000,QUANTUM_MS=25000
const MAX_HOURLY_STARTS=8,MAX_TRIAL_STARTS=24*MAX_HOURLY_STARTS
const JWKS_URL='https://www.googleapis.com/oauth2/v3/certs'
const headers={'cache-control':'no-store','x-content-type-options':'nosniff'}
type Environment=Record<string,any>&{DB?:any}
type Dependencies={
 now?:()=>number;fetcher?:typeof fetch;
 readAcademySchedulerProgress:(db:any,uid:string,now:number)=>Promise<any>;
 runAcademyWork:(db:any,uid:string,now:number,options:any)=>Promise<{completed:boolean;reason?:string}>;
 withAiAccount:(env:any,uid:string)=>any;
 withAiTrial:(env:any,scope:{trialId:string;quantumId:string})=>any;
}
type Configuration={uid:string;trialId:string;cap:number;startAt:number|null;audience:string;email:string;subject:string|null}
type SigningKey=JsonWebKey&{kid?:string;alg?:string;use?:string}
type KeyCache={expiresAt:number;keys:SigningKey[];nextRefreshAt:number;loading?:Promise<SigningKey[]>}
const keyCaches=new WeakMap<typeof fetch,KeyCache>()
const object=(value:any):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const failure=(status:number,code:string)=>Object.assign(new Error(code),{status,code})
const reply=(body:any,status=200)=>Response.json(body,{status,headers})
const finite=(value:any)=>typeof value==='number'&&Number.isFinite(value)?value:null
const configured=(env:Environment)=>env.INSTITUTION_SCHEDULER_ENABLED==='true'

function configuration(env:Environment):Configuration{
 const uid=env.INSTITUTION_ACCOUNT_UID,trialId=env.INSTITUTION_SCHEDULER_TRIAL_ID
 const email=String(env.INSTITUTION_SCHEDULER_SERVICE_ACCOUNT_EMAIL??'').trim().toLowerCase()
 const audience=env.INSTITUTION_SCHEDULER_AUDIENCE,amount=Number(env.INSTITUTION_SCHEDULER_BUDGET_USD??.25)
 const rawStart=env.INSTITUTION_SCHEDULER_START_AT,startAt=rawStart===undefined||rawStart===''?null:Date.parse(rawStart)
 const subject=env.INSTITUTION_SCHEDULER_SERVICE_ACCOUNT_SUB??null
 let url:URL|undefined;try{url=new URL(audience)}catch{}
 if(!env.DB||typeof uid!=='string'||!uid||uid.length>256||typeof trialId!=='string'||!/^[-a-zA-Z0-9_:]{1,120}$/.test(trialId)
  ||!/^[-a-z0-9]+@[-a-z0-9]+\.iam\.gserviceaccount\.com$/.test(email)
  ||!url||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/api/institution-scheduler/tick'
  ||!Number.isFinite(amount)||amount<0||amount>.25||startAt!==null&&!Number.isSafeInteger(startAt)
  ||subject!==null&&(typeof subject!=='string'||!/^\d{1,32}$/.test(subject)))throw failure(503,'scheduler_not_configured')
 return {uid,trialId,cap:Math.round(amount*1e6),startAt,audience,email,subject}
}

async function boundedText(response:Request|Response,max:number):Promise<string>{
 if(Number(response.headers.get('content-length'))>max)throw failure(413,'request_too_large')
 const reader=response.body?.getReader();if(!reader)return ''
 let bytes=0,text='';const decoder=new TextDecoder()
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>max){await reader.cancel();throw failure(413,'request_too_large')}text+=decoder.decode(value,{stream:true})}return text+decoder.decode()}
 finally{reader.releaseLock()}
}

function decodeBase64Url(value:string):Uint8Array{
 if(!/^[A-Za-z0-9_-]+$/.test(value))throw failure(401,'scheduler_identity_required')
 try{return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'=')),char=>char.charCodeAt(0))}
 catch{throw failure(401,'scheduler_identity_required')}
}

async function signingKeys(fetcher:typeof fetch,now:number,kid:string):Promise<SigningKey[]>{
 const cache=keyCaches.get(fetcher)??{expiresAt:0,keys:[],nextRefreshAt:0}
 if(cache.expiresAt>now&&cache.keys.some(key=>key.kid===kid))return cache.keys
 if(cache.loading)return cache.loading
 if(cache.nextRefreshAt>now)throw failure(cache.expiresAt>now?401:503,cache.expiresAt>now?'scheduler_identity_required':'scheduler_identity_unavailable')
 // Unknown kids and provider failures cannot amplify arbitrary requests into
 // an unbounded stream of key fetches. Concurrent refreshes share one promise.
 cache.nextRefreshAt=now+60000;keyCaches.set(fetcher,cache)
 const loading=(async()=>{
   let response:Response
   try{response=await fetcher(JWKS_URL,{redirect:'error',signal:AbortSignal.timeout(5000)})}catch{throw failure(503,'scheduler_identity_unavailable')}
   if(!response.ok)throw failure(503,'scheduler_identity_unavailable')
   let value:any;try{value=JSON.parse(await boundedText(response,65536))}catch{throw failure(503,'scheduler_identity_unavailable')}
   if(!object(value)||!Array.isArray(value.keys)||value.keys.length>16)throw failure(503,'scheduler_identity_unavailable')
   const keys:SigningKey[]=value.keys.filter((key:any)=>object(key)&&key.kty==='RSA'&&key.alg==='RS256'&&key.use==='sig'&&typeof key.kid==='string'&&typeof key.n==='string'&&typeof key.e==='string')
   const maxAge=Number(response.headers.get('cache-control')?.match(/(?:^|,)\s*max-age=(\d+)/i)?.[1]??0)
   cache.expiresAt=now+Math.min(3600,maxAge)*1000;cache.keys=keys
   return keys
 })()
 cache.loading=loading
 try{return await loading}finally{cache.loading=undefined}
}

/** Google Scheduler headers are informational. Only the verified Google
 * signature, exact audience and explicitly allowed service account authorize
 * a request. No client-supplied key URL or owner identity header is trusted. */
export async function verifyInstitutionSchedulerToken(request:Request,env:Environment,now=Date.now(),fetcher:typeof fetch=fetch):Promise<void>{
 const config=configuration(env),token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1]
 if(!token||token.length>12000)throw failure(401,'scheduler_identity_required')
 const parts=token.split('.');if(parts.length!==3)throw failure(401,'scheduler_identity_required')
 let header:any,claims:any
 try{header=JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));claims=JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])))}catch{throw failure(401,'scheduler_identity_required')}
 if(!object(header)||header.alg!=='RS256'||typeof header.kid!=='string'||header.kid.length>128||header.crit!==undefined
  ||!object(claims)||!['https://accounts.google.com','accounts.google.com'].includes(claims.iss)||claims.aud!==config.audience
  ||claims.email_verified!==true||typeof claims.email!=='string'||claims.email.toLowerCase()!==config.email
  ||typeof claims.sub!=='string'||!/^\d{1,32}$/.test(claims.sub)||config.subject!==null&&claims.sub!==config.subject
  ||!Number.isSafeInteger(claims.exp)||!Number.isSafeInteger(claims.iat)||claims.exp*1000<=now||claims.iat*1000>now+30000
  ||claims.exp<=claims.iat||claims.exp-claims.iat>3900||claims.iat*1000<now-3900000
  ||claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf*1000>now+30000))throw failure(401,'scheduler_identity_required')
 const keys=await signingKeys(fetcher,now,header.kid),matches=keys.filter(key=>key.kid===header.kid)
 if(matches.length!==1)throw failure(401,'scheduler_identity_required')
 let valid=false
 try{const key=await crypto.subtle.importKey('jwk',matches[0],{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decodeBase64Url(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1]))}catch{}
 if(!valid)throw failure(401,'scheduler_identity_required')
}

function snapshot(value:any,at:number){
 const training=value?.training??{},tournament=value?.tournament,diagnostics=value?.workDiagnostics,coaching=value?.coaching
 return {observedAt:at,scope:'account_snapshot',background:value?.background===true,
  policies:Object.fromEntries(['academy','staff','service'].map(key=>[key,value?.policies?.[key]?.enabled!==false])),
  training:Object.fromEntries(['pending','running','simulations','completedTrials','dailyUsed','dailyLimit','teachingAvailable'].map(key=>[key,finite(training[key])])),
  tournament:tournament?{id:tournament.id,status:tournament.status,completed:finite(tournament.completed),total:finite(tournament.total),ongoing:tournament.ongoing===true,awaitingPlayer:tournament.awaitingPlayer===true}:null,
  savedVersionsOnly:true,currentBaselineChecked:false,
  recordedVersions:(value?.commanders??[]).slice(0,20).flatMap((commander:any)=>(commander.verified??[]).slice(0,4).map((version:any)=>({commander:commander.id,difficulty:version.difficulty,version:finite(version.version),lessons:finite(version.lessons)}))),
  coaching:coaching?{scope:'account_snapshot',...Object.fromEntries(['pending','running','completed','interrupted','attempts','errors'].map(key=>[key,finite(coaching[key])]))}:null,
  workDiagnostics:diagnostics?Object.fromEntries(['at','elapsedMs','workerSlices','completedScenarios','trainingTicks','workingBytes'].map(key=>[key,finite(diagnostics[key])])):null}
}

const decodeSnapshot=(value:any)=>{try{return typeof value==='string'?JSON.parse(value):null}catch{return null}}
function quantumReceipt(row:any,now:number){
 return {id:row.id,slot:row.slot,sequence:row.sequence,startedAt:row.started_at,finishedAt:row.finished_at,
  status:row.status==='running'&&row.lease_until<=now?'interrupted':row.status,reason:row.status==='running'&&row.lease_until<=now?'lease_expired':row.reason,
  wallMs:row.finished_at===null?null:Math.max(0,row.finished_at-row.started_at),wallTimeIsBillingCPU:false,
  before:decodeSnapshot(row.before_json),after:decodeSnapshot(row.after_json)}
}

/** Read-only projection, including before migrations or before the first tick.
 * Caller authenticates independently (the owner MCP or verified scheduler). */
export async function readInstitutionSchedulerStatus(env:Environment,now=Date.now()){
 const db=env.DB,uid=env.INSTITUTION_ACCOUNT_UID,id=env.INSTITUTION_SCHEDULER_TRIAL_ID,enabled=configured(env)
 const limits={durationMs:DAY,maxStartsPerUtcHour:MAX_HOURLY_STARTS,maxTotalStarts:MAX_TRIAL_STARTS,maxTrialMicrousd:250000}
 if(!db||typeof uid!=='string'||typeof id!=='string')return {enabled,initialized:false,status:enabled?'unconfigured':'disabled',limits}
 if(!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='institution_scheduler_trials'").first())return {enabled,initialized:false,status:enabled?'migration_required':'disabled',limits}
 const trial=await db.prepare('SELECT * FROM institution_scheduler_trials WHERE id=? AND uid=?').bind(id,uid).first()
 if(!trial)return {enabled,initialized:false,status:enabled?'awaiting_first_tick':'disabled',limits}
 const [hours,recent,costs]=await Promise.all([
  db.prepare("SELECT slot,COUNT(*) AS starts,SUM(status='completed') AS completed,SUM(status='skipped') AS skipped,SUM(status='failed') AS failed,SUM(status='interrupted' OR (status='running' AND lease_until<=?)) AS interrupted,COALESCE(SUM(CASE WHEN finished_at IS NOT NULL THEN MAX(0,finished_at-started_at) ELSE 0 END),0) AS wall_ms FROM institution_scheduler_quanta WHERE trial_id=? AND uid=? GROUP BY slot ORDER BY slot").bind(now,id,uid).all(),
  db.prepare('SELECT * FROM institution_scheduler_quanta WHERE trial_id=? AND uid=? ORDER BY started_at DESC,sequence DESC LIMIT 8').bind(id,uid).all(),
  db.prepare('SELECT charge_kind AS kind,COUNT(*) AS requests,SUM(spent) AS charged,SUM(CASE WHEN status=\'held\' THEN amount ELSE 0 END) AS reserved,SUM(input_tokens) AS input_tokens,SUM(output_tokens) AS output_tokens FROM ai_budget_reservations WHERE trial_id=? AND uid=? GROUP BY charge_kind').bind(id,uid).all(),
 ])
 const hourly=hours.results??[],effective=now>=trial.expires_at?'expired':trial.status!=='active'?trial.status:!enabled?'disabled':now<trial.started_at?'waiting':'active'
 return {enabled,initialized:true,status:effective,trialId:id,startedAt:trial.started_at,expiresAt:trial.expires_at,
  limits,budget:{capMicrousd:trial.cap_microusd,chargedMicrousd:trial.spent,reservedMicrousd:trial.reserved,remainingMicrousd:Math.max(0,trial.cap_microusd-trial.spent-trial.reserved),billing:'token_usage_or_conservative_reservation_not_provider_invoice',chargeKinds:costs.results??[]},
  starts:hourly.reduce((n:number,row:any)=>n+Number(row.starts),0),wallMs:hourly.reduce((n:number,row:any)=>n+Number(row.wall_ms),0),wallTimeIsBillingCPU:false,hours:hourly,
  pauseReason:trial.status==='paused'&&((recent.results??[]).slice(0,3).length===3&&(recent.results??[]).slice(0,3).every((row:any)=>['failed','interrupted'].includes(row.status)))?'consecutive_failures':trial.status==='paused'?'paused':null,
  recentQuanta:(recent.results??[]).map((row:any)=>quantumReceipt(row,now))}
}

function delivery(request:Request,now:number){
 const raw=request.headers.get('x-cloudscheduler-scheduletime'),slot=Math.floor(now/HOUR)
 if(raw!==null){
  const at=Date.parse(raw)
  if(!Number.isSafeInteger(at)||at>now+30000||at<now-5*MINUTE||Math.floor(at/HOUR)!==slot)throw failure(400,'stale_schedule_time')
  return {slot,key:'schedule:'+new Date(at).toISOString()}
 }
 return {slot,key:'minute:'+Math.floor(now/MINUTE)}
}

async function startTrial(db:any,config:Configuration,now:number){
 const start=config.startAt??now
 await db.prepare(`INSERT INTO institution_scheduler_trials(id,uid,started_at,expires_at,cap_microusd,reserved,spent,status)
  SELECT ?,?,?,?,?,0,0,'active' WHERE NOT EXISTS(SELECT 1 FROM institution_scheduler_trials WHERE uid=? AND id<>? AND expires_at>?)
  ON CONFLICT(id) DO NOTHING`).bind(config.trialId,config.uid,start,start+DAY,config.cap,config.uid,config.trialId,now).run()
 const trial=await db.prepare('SELECT * FROM institution_scheduler_trials WHERE id=?').bind(config.trialId).first()
 if(!trial||trial.uid!==config.uid||trial.cap_microusd!==config.cap||config.startAt!==null&&trial.started_at!==config.startAt)throw failure(409,'trial_configuration_conflict')
 return trial
}

async function finishQuantum(db:any,id:string,token:string,now:number,status:string,reason:string|null,after:any){
 await db.prepare("UPDATE institution_scheduler_quanta SET finished_at=?,lease_until=0,status=?,reason=?,after_json=? WHERE id=? AND token=? AND status='running' AND lease_until>?")
  .bind(now,status,reason,after===null?null:JSON.stringify(after),id,token,now).run()
}

async function pauseFailedTrial(db:any,id:string):Promise<boolean>{
 const result=await db.prepare(`UPDATE institution_scheduler_trials SET status='paused' WHERE id=? AND status='active'
  AND (SELECT COUNT(*) FROM (SELECT status FROM institution_scheduler_quanta WHERE trial_id=? ORDER BY started_at DESC,sequence DESC LIMIT 3) WHERE status IN ('failed','interrupted'))=3`).bind(id,id).run()
 return !!result.meta?.changes
}

export async function handleInstitutionScheduler(request:Request,env:Environment,dependencies:Dependencies):Promise<Response>{
 const path=new URL(request.url).pathname,isStatus=path==='/api/institution-scheduler/status'
 if(!isStatus&&path!=='/api/institution-scheduler/tick')return reply({error:'not_found'},404)
 if(request.method!==(isStatus?'GET':'POST'))return reply({error:'method_not_allowed'},405)
 // Disabled ticks are inert even if the caller invents identity/configuration.
 if(!isStatus&&!configured(env))return reply({status:'disabled',completed:false})
 try{
  const clock=dependencies.now??Date.now,config=configuration(env),authNow=clock()
  await verifyInstitutionSchedulerToken(request,env,authNow,dependencies.fetcher)
  if(isStatus)return reply(await readInstitutionSchedulerStatus(env,clock()))
  let body:any;try{const text=await boundedText(request,1024);body=text.trim()?JSON.parse(text):{}}catch(error){if((error as any).status===413)throw error;throw failure(400,'invalid_request')}
  if(!object(body)||Object.keys(body).length)throw failure(400,'empty_request_required')
  const db=env.DB,now=clock(),current=delivery(request,now),trial=await startTrial(db,config,now)
  if(trial.status!=='active'||now<trial.started_at||now>=trial.expires_at)return reply({completed:false,status:now>=trial.expires_at?'expired':trial.status!=='active'?trial.status:'waiting',trialId:trial.id,expiresAt:trial.expires_at})
  // Recover only the ledger state; an uncertain attempt is never replayed.
  await db.prepare("UPDATE institution_scheduler_quanta SET status='interrupted',reason='lease_expired' WHERE uid=? AND status='running' AND lease_until<=?").bind(config.uid,now).run()
  if(await pauseFailedTrial(db,trial.id))return reply({completed:false,status:'paused',reason:'consecutive_failures',trialId:trial.id,expiresAt:trial.expires_at})
  const prior=await db.prepare('SELECT * FROM institution_scheduler_quanta WHERE trial_id=? AND delivery_key=?').bind(trial.id,current.key).first()
  if(prior)return reply({duplicate:true,completed:prior.status==='completed',quantum:quantumReceipt(prior,now)})
  const id=crypto.randomUUID(),token=crypto.randomUUID(),deadline=Math.min(now+QUANTUM_MS,trial.expires_at)
  const claimed=await db.prepare(`INSERT INTO institution_scheduler_quanta(id,trial_id,uid,slot,sequence,delivery_key,started_at,lease_until,token,status)
   SELECT ?,?,?,?,(SELECT COALESCE(MAX(sequence),-1)+1 FROM institution_scheduler_quanta WHERE trial_id=? AND slot=?),?,?,?,?,'running'
   WHERE EXISTS(SELECT 1 FROM institution_scheduler_trials WHERE id=? AND uid=? AND status='active' AND started_at<=? AND expires_at>?)
    AND (SELECT COUNT(*) FROM institution_scheduler_quanta WHERE trial_id=? AND slot=?)<?
    AND (SELECT COUNT(*) FROM institution_scheduler_quanta WHERE trial_id=?)<?
    AND NOT EXISTS(SELECT 1 FROM institution_scheduler_quanta WHERE uid=? AND status='running' AND lease_until>?)
   ON CONFLICT DO NOTHING`).bind(id,trial.id,config.uid,current.slot,trial.id,current.slot,current.key,now,now+LEASE_MS,token,trial.id,config.uid,now,now,trial.id,current.slot,MAX_HOURLY_STARTS,trial.id,MAX_TRIAL_STARTS,config.uid,now).run()
  if(!claimed.meta?.changes){
   const duplicate=await db.prepare('SELECT * FROM institution_scheduler_quanta WHERE trial_id=? AND delivery_key=?').bind(trial.id,current.key).first()
   return reply(duplicate?{duplicate:true,completed:duplicate.status==='completed',quantum:quantumReceipt(duplicate,clock())}:{completed:false,status:'limited_or_running',nextEligibleAt:Math.min((current.slot+1)*HOUR,trial.expires_at)})
  }
  let after:any=null
  try{
   const before=snapshot(await dependencies.readAcademySchedulerProgress(db,config.uid,clock()),clock())
   await db.prepare("UPDATE institution_scheduler_quanta SET before_json=? WHERE id=? AND token=? AND status='running' AND lease_until>?").bind(JSON.stringify(before),id,token,clock()).run()
   let outcome:{completed:boolean;reason?:string}
   if(clock()>=deadline)outcome={completed:false,reason:'deadline'}
   else{
    const scoped=dependencies.withAiTrial(dependencies.withAiAccount(env,config.uid),{trialId:trial.id,quantumId:id})
    outcome=await dependencies.runAcademyWork(db,config.uid,clock(),{scheduled:true,nativeScheduler:true,budgetMs:Math.max(0,deadline-clock()),deadline,env:scoped})
   }
   after=snapshot(await dependencies.readAcademySchedulerProgress(db,config.uid,clock()),clock())
   const reason=['paused','deadline','global-capacity','account-busy'].includes(outcome.reason??'')?outcome.reason!:outcome.completed?null:'account-busy'
   await finishQuantum(db,id,token,clock(),outcome.completed?'completed':'skipped',reason,after)
  }catch(error){
   try{after=snapshot(await dependencies.readAcademySchedulerProgress(db,config.uid,clock()),clock())}catch{}
   const status=Number((error as any)?.status),reason=status===413?'storage_capacity':status===409?'state_conflict':status===429?'budget_limit':'work_failed'
   await finishQuantum(db,id,token,clock(),'failed',reason,after)
  }
  const paused=await pauseFailedTrial(db,trial.id)
  const saved=await db.prepare('SELECT * FROM institution_scheduler_quanta WHERE id=? AND trial_id=? AND uid=?').bind(id,trial.id,config.uid).first()
  return reply({completed:saved.status==='completed',...(paused?{status:'paused',reason:'consecutive_failures'}:{}),quantum:quantumReceipt(saved,clock()),trialId:trial.id,expiresAt:trial.expires_at})
 }catch(error){const status=Number((error as any)?.status);return reply({error:status?(error as any).code:'scheduler_unavailable'},[400,401,409,413,503].includes(status)?status:503)}
}
