import {executionReasons} from '../src/game/academy/execution-check'
import {tacticalWorkProgress} from './tactical-work-progress'
import {checkLatestMapGeneration,runPhotorealismProbe,readPhotorealismProbe} from './owner-map-generation.mjs'
import {ACADEMY_RULES} from '../src/game/academy/domain'
import {watchSummary} from './championship-watch'
import {developmentSummary} from './development-registry'
import {INTERNAL_LEARNING_ENABLED} from '../src/game/tactics/domain'
import type {readAcademyProgress,ensureChampionship,runAcademyWork,recoverAcademyStorage} from './academy'
import {readBackgroundWorkStatus} from './work-scheduling.mjs'
import {readBattleVerdictReport} from './battle-verdict-report'

type Db=any
type Environment={DB?:Db;REPLAYS?:any;OPENAI_API_KEY?:string;INSTITUTION_OWNER_EMAIL?:string;INSTITUTION_ACCOUNT_UID?:string}
type Dependencies={readInstitutionSchedulerStatus?:(env:Environment,now?:number)=>Promise<unknown>;recoverAcademyStorage?:typeof recoverAcademyStorage;loadMapFixture?:()=>Promise<any>;generateMap?:(uid:string,key:string,input:any,settings:any,storage?:any)=>Promise<Response>;now?:()=>number;inspectMapGeneration?:(object:any)=>Promise<Response>;reviewMapGeneration?:(object:any)=>Promise<Response>;readAcademyProgress:typeof readAcademyProgress;ensureChampionship:typeof ensureChampionship;runAcademyWork:(...args:Parameters<typeof runAcademyWork>)=>Promise<void|{completed:boolean}>}
type RpcId=string|number|null
const VERSION='2026-07-28',MIN_INTERVAL_MS=10000,LEASE_MS=120000,MAX_BODY_BYTES=16384
const headers={'cache-control':'no-store','x-content-type-options':'nosniff'}
const serverInfo={name:'kombat-institutions',version:'1.2.0'}
const tools=[
 {name:'institutional_progress',description:'Read the configured owner account’s persisted championship results, tactical plan/review progress, internal learning results, service review counts and last maintenance timestamps. Does not run matches or change records.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
 {name:'advance_institution_training',description:'Advance the owner’s championship, internal learning and tactical reviews in bounded persisted steps. Learned changes are adopted only after paired non-regression checks; player lesson screens remain retired. Repeat sequential batches to finish due battles and review full tapes; live leases and a ten-second start interval prevent duplicate work. Returns actual before/after progress.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},
 {name:'check_map_generation',description:'Read the latest actual owner map image, stored job status, immutable authored source and existing cached review. Reports the exact stored description and submitted semantic plan when recorded, omitting source image data. Storage-only: never calls a provider, recovers a job, starts a review or writes data.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
 {name:'test_map_generation',description:'Explicitly run the current release’s one paid photorealism regression on a fixed snapshot copy of the owner-authored plateau-before-settlements project, with all 15 regions and 14 routes. Uses the v181-refined semantic recipe and Flare with only a photographic style atlas as image input; the saved guide is used only for review. The snapshot is not the current live user map. Saves only in an isolated regression namespace; never changes the editor’s maps. Subsequent calls read the same image attempt and resume only its saved background review; failed or interrupted attempts never buy an automatic replacement image or review. Returns the complete saved WebP, snapshot identity, input digest and measured timing.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true}},
 {name:'check_map_photorealism',description:'Read only the saved current authored-snapshot photorealism regression, or the most recent saved historical regression if the current revision has no record. Returns its exact revision, fixture origin, whether it belongs to the current fixture, complete saved WebP and already-cached review verdicts. Older synthetic fixture results do not verify the current authored snapshot. Never starts, resumes or repeats image generation or model review; never makes a provider request or changes stored records.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
 {name:'battle_verdict_report',description:'Read the honest-network-battle report: online battles per day, shares of server-confirmed, disputed and failed (non-reproducible) verdicts, pending queue, measured order/duration limits, re-simulation cost and recent failures. Read-only apart from expiring overdue verdicts; never re-simulates.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}
]
const object=(value:unknown):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const reply=(id:RpcId,result:unknown,status=200)=>Response.json({jsonrpc:'2.0',id,result},{status,headers})
const error=(id:RpcId,code:number,message:string,status=400)=>Response.json({jsonrpc:'2.0',id,error:{code,message}},{status,headers})
const toolResult=(value:unknown,isError=false)=>({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value,isError})

function mapToolResult(value:any){
 const {image,...summary}=value
 const output=toolResult(summary,['unavailable','failed'].includes(summary.status))
 return image?{...output,content:[...output.content,image]}:output
}

async function bodyText(request:Request):Promise<string>{
 if(Number(request.headers.get('content-length'))>MAX_BODY_BYTES)throw Object.assign(new Error('Request too large'),{status:413})
 const reader=request.body?.getReader();if(!reader)return ''
 const decoder=new TextDecoder();let bytes=0,text=''
 try{
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength
   if(bytes>MAX_BODY_BYTES){await reader.cancel();throw Object.assign(new Error('Request too large'),{status:413})}
   text+=decoder.decode(value,{stream:true})
  }
  return text+decoder.decode()
 }finally{reader.releaseLock()}
}

async function maintenanceProgress(db:Db,uid:string,now:number){
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='institution_maintenance'").first()
 const row=exists?await db.prepare('SELECT started_at,finished_at,lease_until,runs,completed_runs,error_code FROM institution_maintenance WHERE uid=?').bind(uid).first():null
 const workerExists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='academy_foreground_work'").first()
 const worker=workerExists?await db.prepare('SELECT started_at,lease_until FROM academy_foreground_work WHERE uid=?').bind(uid).first():null
 const workerActive=!!worker&&worker.lease_until>now
 const eligible=[...(row?[row.started_at+MIN_INTERVAL_MS,row.lease_until]:[]),...(workerActive?[worker.lease_until]:[])]
 return {initialized:!!row,runs:Number(row?.runs??0),completedRuns:Number(row?.completed_runs??0),lastInvocationAt:row?.started_at??null,lastFinishedAt:row?.finished_at??null,
  leaseActive:!!row&&row.lease_until>now||workerActive,nextEligibleAt:eligible.length?Math.max(...eligible):null,error:row?.error_code??null,
  workerLease:{initialized:!!worker,active:workerActive,expired:!!worker&&worker.lease_until>0&&worker.lease_until<=now,startedAt:worker?.started_at??null,leaseUntil:worker?.lease_until||null},
  backgroundQueue:await readBackgroundWorkStatus(db,uid,now)}
}

/** Counts only: case statements, raw replay payloads and identities never leave
 * the account-scoped read surface. No CREATE/UPDATE is performed by this path. */
export async function readInstitutionProgress(db:Db,uid:string,now:number,readAcademy:typeof readAcademyProgress){
 const safe="CASE WHEN json_valid(payload) THEN payload ELSE '{}' END",status=`json_extract(${safe},'$.status')`
 const [academy,maintenance,counts,tasks]=await Promise.all([
  readAcademy(db,uid,now),maintenanceProgress(db,uid,now),
  db.prepare(`SELECT COUNT(*) AS total,COALESCE(SUM(NOT json_valid(payload)),0) AS malformed,
   COALESCE(SUM(${status}='awaiting_explanation'),0) AS awaiting,
   COALESCE(SUM(${status}='review_open'),0) AS reviewing,
   COALESCE(SUM(${status}='closed_training_required'),0) AS training_required,
   COALESCE(SUM(${status}='closed_no_violation'),0) AS no_violation,
   COALESCE(SUM(${status}='archived_legacy'),0) AS archived
   FROM service_investigations WHERE uid=?`).bind(uid).first(),
  db.prepare(`SELECT json_extract(CASE WHEN json_valid(t.value) THEN t.value ELSE '{}' END,'$.status') AS status,COUNT(*) AS count
   FROM service_investigations s,json_each(CASE WHEN json_valid(s.payload) THEN s.payload ELSE '{}' END,'$.correctiveTasks') t
   WHERE s.uid=? GROUP BY status`).bind(uid).all(),
 ])
 const correctiveTasks={pending:0,queued:0,monitoring:0,verified:0,rejected:0}
 for(const row of tasks.results??[])if(Object.hasOwn(correctiveTasks,row.status))correctiveTasks[row.status as keyof typeof correctiveTasks]=Number(row.count)
 let tactics:any={enabled:true,lessons:'internal',internalLearning:INTERNAL_LEARNING_ENABLED}
 {const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_reviews'").first();if(exists){const reviews=(await db.prepare('SELECT status,COUNT(*) AS count FROM tactical_reviews WHERE uid=? GROUP BY status').bind(uid).all()).results;tactics={...tactics,reviews}}}
 if((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_candidates'").first())?.name){
  tactics.experiments=await tacticalWorkProgress(db,uid)
  tactics.candidateStates=(await db.prepare('SELECT status,COUNT(*) AS count FROM tactical_candidates WHERE uid=? GROUP BY status').bind(uid).all()).results
  if((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_plans'").first())?.name){
   const current=await db.prepare("SELECT p.commander,p.mode,p.map_id AS mapId,p.version,json_extract(p.payload,'$.id') AS planId,json_extract(p.payload,'$.verification.candidateId') AS candidateId FROM tactical_plans p WHERE p.uid=? AND p.version=(SELECT MAX(latest.version) FROM tactical_plans latest WHERE latest.uid=p.uid AND latest.mode=p.mode AND latest.commander=p.commander AND latest.map_id=p.map_id) AND json_extract(p.payload,'$.verification.accepted')=1 AND json_extract(p.payload,'$.verification.rulesVersion')=? AND json_extract(p.payload,'$.verification.defenseRules')=2 ORDER BY p.commander,p.mode,p.map_id").bind(uid,ACADEMY_RULES).all()
   tactics.currentVerifiedPlans=current.results??[]
   // Assignment and a recorded order are separate facts. Project only the
   // matching version's small receipt; do not load replay or candidate blobs.
   const receipts=new Map<string,any>()
   if(tactics.currentVerifiedPlans.length&&(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='development_tasks'").first())?.name){
    const rows=await db.prepare("SELECT id,commander,json_extract(payload,'$.sourceMode') AS mode,json_extract(payload,'$.engineVersion') AS rulesVersion,json_extract(payload,'$.appliedVersionId') AS planId,json_extract(payload,'$.observation') AS observation,json_extract(payload,'$.executionCheck') AS executionCheck FROM development_tasks WHERE uid=? AND id IN (SELECT value FROM json_each(?)) AND status IN ('applied','observed','completed')").bind(uid,JSON.stringify(tactics.currentVerifiedPlans.map((p:any)=>`tactic-candidate:${p.candidateId}`))).all()
    for(const row of rows.results??[])receipts.set(row.id,row)
   }
   tactics.currentVerifiedPlans=tactics.currentVerifiedPlans.map((plan:any)=>{
    const receipt=receipts.get(`tactic-candidate:${plan.candidateId}`),observation=receipt?.observation?JSON.parse(receipt.observation):null
    const matched=receipt?.commander===plan.commander&&receipt?.mode===plan.mode&&receipt?.rulesVersion===ACADEMY_RULES&&receipt?.planId===plan.planId&&observation?.versionId===plan.planId&&observation?.tactic?.version===plan.version&&typeof observation?.matchId==='string'&&!!observation.matchId&&typeof observation?.eventId==='string'&&!!observation.eventId
    return {...plan,executionObserved:matched,observation:matched?observation:null,executionScope:{mode:plan.mode,mapId:plan.mapId},executionCheck:receipt?.executionCheck?JSON.parse(receipt.executionCheck):{reasonCode:matched?'execution_observed':'no_qualifying_match',reason:executionReasons[matched?'execution_observed':'no_qualifying_match']}}
   })
  }
 }
 return {observedAt:now,tactics,championshipWatch:await watchSummary(db,uid),development:await developmentSummary(db,uid),academy:{...academy,recentVerifications:academy.recentVerifications.map(({verification,...trial})=>({...trial,verification:{accepted:verification!.accepted,reason:verification!.reason,pairs:verification!.pairs,improvement:verification!.improvement,holdoutBefore:verification!.holdout.before.score,holdoutAfter:verification!.holdout.after.score}}))},service:{total:Number(counts?.total??0),awaitingExplanation:Number(counts?.awaiting??0),reviewing:Number(counts?.reviewing??0),
  closedTrainingRequired:Number(counts?.training_required??0),closedNoViolation:Number(counts?.no_violation??0),archivedLegacy:Number(counts?.archived??0),malformed:Number(counts?.malformed??0),correctiveTasks},maintenance}
}

async function claimWork(db:Db,uid:string,now:number,token:string):Promise<boolean>{
 await db.prepare(`CREATE TABLE IF NOT EXISTS institution_maintenance (
  uid TEXT PRIMARY KEY,started_at INTEGER NOT NULL,finished_at INTEGER,lease_until INTEGER NOT NULL,
  lease_token TEXT NOT NULL,runs INTEGER NOT NULL DEFAULT 0,completed_runs INTEGER NOT NULL DEFAULT 0,error_code TEXT
 )`).run()
 const result=await db.prepare(`INSERT INTO institution_maintenance(uid,started_at,lease_until,lease_token,runs,completed_runs) VALUES(?,?,?,?,1,0)
  ON CONFLICT(uid) DO UPDATE SET started_at=excluded.started_at,lease_until=excluded.lease_until,lease_token=excluded.lease_token,runs=institution_maintenance.runs+1,error_code=NULL
  WHERE institution_maintenance.lease_until<=? AND institution_maintenance.started_at<=?`).bind(uid,now,now+LEASE_MS,token,now,now-MIN_INTERVAL_MS).run()
 return !!result.meta?.changes
}

async function finishWork(db:Db,uid:string,token:string,now:number,successful:boolean,errorCode='work_failed'):Promise<void>{
 await db.prepare(`UPDATE institution_maintenance SET finished_at=?,lease_until=0,completed_runs=completed_runs+?,error_code=? WHERE uid=? AND lease_token=?`)
  .bind(now,successful?1:0,successful?null:errorCode,uid,token).run()
}

/** Stateless MCP transport. The oai-authenticated-user-email header is trusted
 * only at the Sites edge, which removes client-supplied identity headers. There
 * is intentionally no body/query parameter for choosing a user account. */
export async function handleInstitutionMaintenance(request:Request,env:Environment,dependencies:Dependencies):Promise<Response>{
 if(request.method!=='POST')return Response.json({error:'Use POST for JSON-RPC requests'},{status:405,headers:{...headers,allow:'POST'}})
 if(!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(request.headers.get('content-type')??''))return error(null,-32600,'Content-Type must be application/json',415)
 let input:any
 try{input=JSON.parse(await bodyText(request))}catch(reason){return error(null,(reason as any)?.status===413?-32600:-32700,(reason as any)?.status===413?'Request too large':'Invalid JSON',(reason as any)?.status===413?413:400)}
 const hasId=object(input)&&Object.hasOwn(input,'id'),id:RpcId=hasId&&(typeof input.id==='string'||typeof input.id==='number'&&Number.isFinite(input.id)||input.id===null)?input.id:null
 if(!object(input)||input.jsonrpc!=='2.0'||typeof input.method!=='string'||hasId&&id===null&&input.id!==null||Object.keys(input).some(key=>!['jsonrpc','id','method','params'].includes(key))||input.params!==undefined&&!object(input.params))return error(null,-32600,'Invalid JSON-RPC request')
 if(input.method==='notifications/initialized'&&!hasId)return new Response(null,{status:202,headers})
 if(!hasId)return error(null,-32600,'A request id is required')
 if(input.method==='server/discover')return reply(id,{supportedVersions:[VERSION],capabilities:{tools:{}},serverInfo})
 if(input.method==='initialize')return reply(id,{protocolVersion:VERSION,capabilities:{tools:{}},serverInfo})
 if(input.method==='tools/list')return reply(id,{tools})
 if(input.method==='ping')return reply(id,{})
 if(input.method!=='tools/call')return error(id,-32601,'Method not found',404)

 const owner=typeof env.INSTITUTION_OWNER_EMAIL==='string'?env.INSTITUTION_OWNER_EMAIL.trim().toLowerCase():'',uid=typeof env.INSTITUTION_ACCOUNT_UID==='string'?env.INSTITUTION_ACCOUNT_UID.trim():''
 const identity=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase()
 if(!identity)return error(id,-32001,'Authenticated owner identity required',401)
 if(!owner||!uid||!env.DB)return error(id,-32000,'Institution maintenance is not configured',503)
 if(identity!==owner)return error(id,-32003,'This tool is restricted to the configured owner',403)
 const params=input.params
 if(!object(params)||Object.keys(params).some(key=>!['name','arguments','_meta'].includes(key))||!tools.some(tool=>tool.name===params.name)||params.arguments!==undefined&&(!object(params.arguments)||Object.keys(params.arguments).length))return error(id,-32602,'Choose a supported tool with an empty arguments object')
 if(params.name==='check_map_photorealism'){
  if(!env.REPLAYS)return error(id,-32000,'Map storage unavailable',503)
  try{return reply(id,mapToolResult(await readPhotorealismProbe(env.REPLAYS,uid)))}
  catch{return reply(id,toolResult({status:'unavailable',source:'photorealism-regression',originalUserMap:false,message:'Could not read the saved photorealism regression. No provider request was made.'},true))}
 }
 if(params.name==='test_map_generation'){
  if(!env.REPLAYS||!env.OPENAI_API_KEY||!dependencies.loadMapFixture||!dependencies.generateMap||!dependencies.inspectMapGeneration)return error(id,-32000,'Map generation unavailable',503)
  try{return reply(id,mapToolResult(await runPhotorealismProbe(env,uid,dependencies.loadMapFixture,dependencies.generateMap,dependencies.inspectMapGeneration,dependencies.reviewMapGeneration)))}
  catch(reason){
   const status=Number((reason as any)?.status),stage=(reason as any)?.probeStage==='generation_start'?'generation_start':'claim_or_artifact'
   const diagnostic={stage,...([400,413,422,503].includes(status)&&{httpStatus:status})}
   console.warn('map_photorealism_probe_failed',diagnostic.stage,diagnostic.httpStatus??'unknown')
   return reply(id,toolResult({status:'unavailable',source:'photorealism-regression',originalUserMap:false,diagnostic,message:'Could not verify the controlled photorealism regression. A recorded attempt will not be submitted again.'},true))
  }
 }
 if(params.name==='check_map_generation'){
  if(!env.REPLAYS)return error(id,-32000,'Map storage unavailable',503)
  try{return reply(id,mapToolResult(await checkLatestMapGeneration(env.REPLAYS,uid)))}
  catch{return reply(id,toolResult({status:'unavailable',message:'Could not verify the existing map generation.'},true))}
 }
 const db=env.DB,clock=dependencies.now??Date.now,now=clock(),readAcademy=dependencies.readAcademyProgress
 if(params.name==='battle_verdict_report'){
  try{return reply(id,toolResult(await readBattleVerdictReport(db,now)))}
  catch{return reply(id,toolResult({status:'unavailable',message:'Could not read battle verdicts.'},true))}
 }
 try{
  const before=await readInstitutionProgress(db,uid,now,readAcademy)
  if(params.name==='institutional_progress'){
   // Read-only, separately attributed trial accounting. Failure of this optional
   // ledger must not hide the player's existing championship and learning data.
   const serverTrial=dependencies.readInstitutionSchedulerStatus
    ?await dependencies.readInstitutionSchedulerStatus(env,now).catch(()=>({status:'unavailable'}))
    :undefined
   return reply(id,toolResult({...before,...(serverTrial?{serverTrial}:{})}))
  }
  // Free only verified obsolete snapshots before a full database can reject
  // the work lease itself. Reads never trigger maintenance.
  const storage=await dependencies.recoverAcademyStorage?.(db,uid,env.REPLAYS,now,{limit:128})
  const token=crypto.randomUUID(),claimed=await claimWork(db,uid,now,token)
  if(!claimed)return reply(id,toolResult({completed:false,reason:'A work quantum is already running or was started less than ten seconds ago.',before,after:await readInstitutionProgress(db,uid,clock(),readAcademy)}))
  try{
   // The explicit first activation starts/resumes the requested season. Later
   // scheduled ticks must not undo the player's background toggle or silently
   // create another season after this one finishes.
   if(before.maintenance.completedRuns===0)await dependencies.ensureChampionship(db,uid,now)
   // All internal work shares the same bounded, checkpointed execution budget.
   const outcome=await dependencies.runAcademyWork(db,uid,now,{scheduled:true,env,storageMaintained:!!dependencies.recoverAcademyStorage})
   if(outcome?.completed===false){
    await finishWork(db,uid,token,clock(),false,'work_in_progress')
    return reply(id,toolResult({completed:false,reason:(outcome as any).reason==='global-capacity'?'Background capacity is busy; the account keeps its queue position and saved continuation.':'Account work is already running; its saved continuation remains queued.',before,after:await readInstitutionProgress(db,uid,clock(),readAcademy)}))
   }
   await finishWork(db,uid,token,clock(),true)
  }catch(reason){
   const status=Number((reason as any)?.status),code=status===413?'storage_capacity':status===409?'state_conflict':'work_failed'
   await finishWork(db,uid,token,clock(),false,code)
   return reply(id,toolResult({completed:false,...(storage?{storage}:{}),errorCode:code,error:'The work quantum did not finish. Persisted results are shown; unfinished work remains resumable.',before,after:await readInstitutionProgress(db,uid,clock(),readAcademy)},true))
  }
  return reply(id,toolResult({completed:true,...(storage?{storage}:{}),before,after:await readInstitutionProgress(db,uid,clock(),readAcademy)}))
 }catch{return reply(id,toolResult({error:'Institution progress could not be read. No progress is being claimed; try again.'},true))}
}
