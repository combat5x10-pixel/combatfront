import {withPlayerLanguage} from './player-language.mjs'
import {gameLocalizedText} from '../shared/language.mjs'
import {pinTacticMap,readTacticMap} from './tactical-map-publication'
import {isWorkshopMapId} from '../src/core/maps/types'
import {validReportId} from '../shared/report-schema.mjs';
import {scoutObservationProposal,rememberOpeningMarches} from './scout-observation'
import {academyArchiveReader,reviewTape} from './academy-battle-archive'
import {observeDevelopmentReport,developmentReportSource,reportEventStatements,backfillDevelopmentHistory} from './development-registry'
import {observeTacticalReport} from './tactical-observations'
import {submitTacticalCandidate,readTacticalCandidates,processTacticalCandidates,readTacticalCandidateEvidence} from './tactical-candidates'
import {unpackForces} from '../src/game/brigade/debrief'
import {COMMANDERS,validCommander,ACADEMY_RULES} from '../src/game/academy/domain'
import {tacticalChatIntent} from '../src/game/academy/programs'
import {lessonContract} from '../src/game/academy/lesson-contract'
import {defaultTactic,validateTactic,validTacticalCommander,type TacticalPlan,type TacticalMode,type TacticalCommander} from '../src/game/tactics/domain'
import {discussTactics,TACTICAL_CONTINUATION_MAX_BYTES} from './tactics-dialogue'
import {decodeStoredReport} from './report-storage.mjs'
import {readBrigadeReplayPlayback} from './brigade-replay-playback'
import {validBrigadeReplayHeader} from '../src/game/brigade/cloud-replay'

const initialized=new WeakSet<object>()
const fail=(status:number,text:string):never=>{throw Object.assign(new Error(text),{status})}
export async function tacticalTables(db:any){
 if(initialized.has(db))return
 await db.prepare('CREATE TABLE IF NOT EXISTS tactical_plans(uid TEXT NOT NULL,mode TEXT NOT NULL,commander TEXT NOT NULL,map_id TEXT NOT NULL,version INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(uid,mode,commander,map_id,version))').run()
 await db.prepare('CREATE TABLE IF NOT EXISTS tactical_journal(uid TEXT NOT NULL,id TEXT NOT NULL,commander TEXT NOT NULL,mode TEXT NOT NULL,at INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(uid,id))').run()
 await db.prepare('CREATE TABLE IF NOT EXISTS tactical_reviews(uid TEXT NOT NULL,id TEXT NOT NULL,mode TEXT NOT NULL,status TEXT NOT NULL,at INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(uid,id))').run()
 await db.prepare('CREATE TABLE IF NOT EXISTS tactical_coaching(uid TEXT NOT NULL,id TEXT NOT NULL,battle_id TEXT NOT NULL,commander TEXT NOT NULL,mode TEXT NOT NULL,status TEXT NOT NULL,lease_until INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,at INTEGER NOT NULL,error TEXT,PRIMARY KEY(uid,id))').run()
 await db.prepare('CREATE TABLE IF NOT EXISTS tactical_coaching_continuations(uid TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(uid,id))').run()
 initialized.add(db)
}
export async function readTacticalPlans(db:any,uid:string):Promise<TacticalPlan[]> {
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_plans'").first()
 const rows=exists?(await db.prepare('SELECT p.payload FROM tactical_plans p JOIN (SELECT mode,commander,map_id,MAX(version) AS version FROM tactical_plans WHERE uid=? GROUP BY mode,commander,map_id) h ON p.mode=h.mode AND p.commander=h.commander AND p.map_id=h.map_id AND p.version=h.version WHERE p.uid=?').bind(uid,uid).all()).results??[]:[]
 const plans=rows.map((r:any)=>JSON.parse(r.payload)) as TacticalPlan[]
 for(const mode of ['battalion','brigade'] as const)for(const id of [...COMMANDERS.map(c=>c.id),'brigadier-ai','brigadier-friendly'] as TacticalCommander[])if(!plans.some(p=>p.mode===mode&&p.commander===id&&p.mapId==='any'))plans.push(defaultTactic(id,mode))
 return plans
}
async function journal(db:any,uid:string,id:string,commander:string,mode:string,payload:any,at=Date.now()){
 await db.prepare('INSERT OR IGNORE INTO tactical_journal(uid,id,commander,mode,at,payload) VALUES(?,?,?,?,?,?)').bind(uid,id,commander,mode,at,JSON.stringify(payload)).run()
}
const tacticalDrills=['skill-01','skill-13','skill-15','skill-22','skill-23','skill-31','skill-37','skill-40','skill-49'] as const
type TacticalDrill=(typeof tacticalDrills)[number]
/** The replay suggests a diagnostic, never a verdict about information the AI
 * could see at the time. Its success criterion is the executable lesson contract. */
export function tacticalTrainingNeed(trace:any,work:any):{kind:TacticalDrill;reason:string}|undefined{
 if(work.frames<2||!['blue','red'].includes(trace?.side))return
 if(work.evidence?.source==='reports'&&!Number.isInteger(trace?.sector))return
 const observation=work.observations?.[`${trace?.sector??0}:${trace?.side??'red'}`]
 if((observation?.maxRearThreat??0)>0)return {kind:'skill-23',reason:'В записи противник прошёл в тыл. Проверить обнаружение, возврат доступной группы и перехват; запись сама по себе не доказывает, что скрытый противник был виден комбату.'}
 if(observation?.gunLostAt!==undefined)return {kind:'skill-22',reason:`Своё орудие потеряно на ${Math.round(observation.gunLostAt)} с. Проверить прикрытие подходов; причину потери сопоставить с приказами и огнём.`}
 if((observation?.maxStall??0)>=30)return {kind:'skill-49',reason:`Запись показывает до ${Math.round(observation.maxStall)} с без нового продвижения. Проверить смену доступного маршрута при сохранении прикрытия.`}
 if((trace?.events??[]).filter((e:any)=>e.status==='blocked').length>=3)return {kind:'skill-13',reason:'Несколько приказов не исполнены. Проверить сбор достаточной группы и выполнимое продвижение с прикрытием орудия.'}
 return
}
function requestedDrill(value:unknown):{kind:TacticalDrill;reason:string}|undefined{
 if(typeof value!=='string')return
 try{const request=JSON.parse(value);if(tacticalDrills.includes(request.kind)&&typeof request.reason==='string'&&request.reason.trim())return {kind:request.kind,reason:request.reason.slice(0,1500)}}catch{}
 return
}
async function queueTacticalDrill(db:any,uid:string,id:string,commander:string,mode:TacticalMode,battleId:string|undefined,request:{kind:TacticalDrill;reason:string},requestedByPlayer=false){
 if(!validCommander(commander)||!tacticalDrills.includes(request.kind))return undefined
 const prior=await db.prepare('SELECT payload FROM tactical_journal WHERE uid=? AND id=?').bind(uid,id).first();if(prior)return JSON.parse(prior.payload).training
 const contract=lessonContract(request.kind),{ingestTacticalTrainingRequest}=await import('./academy')
 const training=await ingestTacticalTrainingRequest(db,uid,{id,commander,kind:request.kind,requestedByPlayer,issuer:mode==='brigade'?'staff':'academy',mode,objective:contract.title,requiredAction:contract.instructions,successCriterion:contract.criterion+' '+contract.common+' Улучшение принимается только после парного сравнения и проверки прежних навыков без ухудшения поражений, потерь орудий и сопоставимых потерь войск.',evidenceIds:battleId?[battleId]:[],at:Date.now()})
 await journal(db,uid,id,commander,mode,{kind:'training-assignment',actor:mode==='brigade'?'Глава Генштаба → Академия':'Глава Академии',battleId,training,title:contract.title,text:`${request.reason}\nЗадание: ${contract.instructions}\nПроверка: ${contract.criterion} ${contract.common}\nЗадание передано внутреннему обучению. Действующая тактика сохраняется до подтверждения изменения поведения.`,criterion:contract.criterion})
 return training
}
/** The accepted patch and a proposed branch plan are different evidence objects.
 * Report the exact saved result; never promote a draft because a related drill passed. */
export async function syncTacticalTrainingReceipts(db:any,uid:string){
 await tacticalTables(db)
 const rows=(await db.prepare("SELECT j.id,j.commander,j.mode,j.payload FROM tactical_journal j LEFT JOIN tactical_journal r ON r.uid=j.uid AND r.id='training-receipt:'||j.id WHERE j.uid=? AND json_extract(j.payload,'$.kind')='training-assignment' AND r.id IS NULL ORDER BY j.at ASC LIMIT 200").bind(uid).all()).results??[]
 if(!rows.length)return
 const {readAcademyState}=await import('./academy-history.mjs'),state=await readAcademyState(db,uid);if(!state)return
 const {readOperationalAcademy}=await import('./academy'),operational=await readOperationalAcademy(db,uid)
 for(const entry of rows){const assignment=JSON.parse(entry.payload),training=assignment.training
  // Migration or a rejected candidate may have queued a successor. A final
  // receipt must not describe the first failed attempt as the whole task.
  let job=(state.jobs??[]).filter((j:any)=>j.lessonId===training.lessonId&&j.commander===entry.commander).at(-1)
  if(!job&&training.jobId){const archived=await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='job' AND id=?").bind(uid,training.jobId).first();if(archived)job=JSON.parse(archived.payload)}
  if(!job||!['done','failed'].includes(job.state))continue
  const result=job.checkpoint?.result,accepted=job.state==='done'&&result?.accepted===true,profile=operational.profiles[entry.commander]?.exam,current=accepted&&result.rulesVersion===ACADEMY_RULES&&!!profile?.lessonIds.includes(training.lessonId)
  const score=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value.toFixed(1):'нет измерения'
  const comparison=result?`Контроль: ${score(result.holdout?.before?.score)} → ${score(result.holdout?.after?.score)} балла; пар ${result.pairs}. `:''
  await journal(db,uid,'training-receipt:'+entry.id,entry.commander,entry.mode,{kind:'training-result',actor:'Академия · результат проверки',battleId:assignment.battleId,training:{...training,jobId:job.id,state:job.state,accepted,current,version:current?profile!.version:null,pairs:result?.pairs??job.checkpoint?.rows?.length??0},title:assignment.title,text:`${current?'На момент доклада проверка поведения принята и применима.':accepted?'Историческая проверка принята; применимость к текущему профилю и тактической схеме не подтверждена.':job.state==='failed'?'Проверка прервана; улучшение не подтверждено, действующее поведение сохранено.':'Улучшение не подтверждено; действующее поведение сохранено.'} ${comparison}${result?.reason??job.error??'Испытание не завершено.'} Предложенная схема боя остаётся отдельной гипотезой; прохождение упражнения не подтверждает все её ветви.`,verification:result?{accepted:result.accepted,pairs:result.pairs,improvement:result.improvement,reason:result.reason,rulesVersion:result.rulesVersion}:undefined})
 }
}
export async function saveTacticalPlan(db:any,uid:string,raw:any,expected:number,source:TacticalPlan['source']='player',basedOn?:string){
 await tacticalTables(db)
 const input=validateTactic(raw);delete input.verification
 if(isWorkshopMapId(input.mapId))await readTacticMap(db,uid,input.mapId)
 const prior=await db.prepare('SELECT version FROM tactical_plans WHERE uid=? AND mode=? AND commander=? AND map_id=? ORDER BY version DESC LIMIT 1').bind(uid,input.mode,input.commander,input.mapId).first()
 const version=Number(prior?.version??1)
 if(expected!==version)fail(409,'Тактика уже изменилась. Обновите досье перед сохранением.')
 const plan:TacticalPlan={...input,id:crypto.randomUUID(),version:version+1,createdAt:Date.now(),source,basedOn,status:'assigned'}
 try{await db.prepare('INSERT INTO tactical_plans(uid,mode,commander,map_id,version,payload) VALUES(?,?,?,?,?,?)').bind(uid,plan.mode,plan.commander,plan.mapId,plan.version,JSON.stringify(plan)).run()}catch{fail(409,'Редакция уже сохранена другим запросом. Обновите досье.')}
 await journal(db,uid,`plan:${plan.id}`,plan.commander,plan.mode,{kind:'order',actor:plan.mode==='brigade'?'Глава Генштаба':'Глава Академии',text:`Назначена редакция ${plan.version}: ${plan.name}. ${source==='review'?'Опытное изменение после разбора; улучшение ещё не подтверждено.':'Применяется со следующего боя.'}`,plan})
 return plan
}
export async function enqueueTacticalReview(db:any,uid:string,id:string,mode:TacticalMode,evidence:any){
 await tacticalTables(db)
 const now=Date.now(),record=JSON.stringify({evidence,cursor:0,frames:0,events:0,first:null,last:null,gaps:0,moments:[]})
 const insert=db.prepare('INSERT OR IGNORE INTO tactical_reviews(uid,id,mode,status,at,payload) VALUES(?,?,?,?,?,?)').bind(uid,id,mode,'pending',now,record)
 await db.batch([insert,...await reportEventStatements(db,uid,id,mode,evidence,now)])
}
/** All saved reports are discovered durably. A report arriving before its tape
 * remains eligible for a later replay pass; there is no latest-N loss window. */
export async function discoverTacticalReports(db:any,uid:string){
 await tacticalTables(db)
 for(const [table,mode,time] of [['enemy_battle_reports','battalion','finished_at'],['brigade_reports','brigade','updated_at']] as const){
  const rows=(await db.prepare(`SELECT r.id,r.payload FROM ${table} r LEFT JOIN tactical_reviews t ON t.uid=r.uid AND t.id=r.id WHERE r.uid=? AND t.id IS NULL ORDER BY r.${time} ASC LIMIT 2`).bind(uid).all()).results??[]
  for(const row of rows){const report=await decodeStoredReport(row.payload);await enqueueTacticalReview(db,uid,row.id,report.count===1?'battalion':mode,{report:{id:report.id,durationSeconds:report.durationSeconds},title:report.title,finishedAt:report.finishedAt,mapId:report.battle?.mapId??report.mapIds?.[0],source:table==='enemy_battle_reports'?'enemy-reports':'reports'})}
 }
}
export async function tacticalReplayPage(db:any,env:any,uid:string,evidence:any,cursor:number,opened?:ReturnType<typeof reviewTape>){
 if(evidence.visual){const v=evidence.visual
  if(v.ref&&cursor<v.chunks){const row=await db.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='visual' AND id=?").bind(uid,`${v.ref}:${cursor}`).first();if(!row)return {waiting:true};const block=JSON.parse(row.payload);return {block,next:cursor+1,done:cursor+1>=v.chunks&&!v.frames?.length&&!v.orders?.length}}
  return {block:{frames:v.frames??[],orders:v.orders??[]},next:cursor+1,done:true}
 }
 if(!evidence.report?.id||!env?.REPLAYS)return {waiting:true}
 const tape=await (opened??reviewTape(db,env,uid,evidence))
 if(!tape||cursor<0||cursor>=tape.count)return {waiting:true}
 try{
  return {block:await tape.read(cursor),next:cursor+1,done:cursor+1===tape.count,recovered:!tape.complete,revision:tape.revision}
 }catch(error){
  if((error as any)?.status===503)return {waiting:true}
  throw error
 }
}
export function scanReplayBlock(work:any,block:any){
 const frames=block.frames??[],events=block.orders??block.events??[]
 rememberOpeningMarches(work,events)
 for(const f of frames){const t=Number(f.seconds);if(!Number.isFinite(t)||work.last!==null&&t<=work.last)continue
  if(work.last!==null&&t-work.last>2.1)work.gaps++
  work.first??=t;work.last=t;work.frames++
  work.observations??={}
  const groups:any[]=f.packedForces?f.packedForces.map((packed:string,sector:number)=>({sector,forces:unpackForces(packed).map(p=>({side:p[0]?'red':'blue',x:p[2]/100,y:p[3]/100,troops:p[4]/100})),guns:(f.guns?.[sector]??[]).map((p:number[])=>({side:p[0]?'red':'blue',hp:p[3]/100}))})):[{sector:0,forces:f.units?f.units.filter((p:any)=>p[2]!=='gun').map((p:any)=>({side:p[1],x:p[3],y:p[4],troops:p[5]})):f.forces??[],guns:f.units?f.units.filter((p:any)=>p[2]==='gun').map((p:any)=>({side:p[1],hp:p[5]})):f.artillery??[]}]
  for(const group of groups)for(const side of ['blue','red']){
   const own=group.forces.filter((p:any)=>p.side===side),live=own.reduce((n:number,p:any)=>n+p.troops,0),progress=Math.max(0,...own.filter((p:any)=>p.troops>=4).map((p:any)=>side==='red'?p.y:19-p.y)),hp=group.guns.find((g:any)=>g.side===side)?.hp,key=`${group.sector}:${side}`
   const prior=work.observations[key],rearThreat=group.forces.filter((p:any)=>p.side!==side&&p.troops>0&&(side==='red'?p.y<=4:p.y>=15)).reduce((n:number,p:any)=>n+p.troops,0)
   if(prior&&hp!==undefined&&hp<prior.hp)work.moments.push({seconds:t,kind:'gun_damage',side,sector:group.sector,before:prior.hp,after:hp})
   if(prior&&live<prior.live-5)work.moments.push({seconds:t,kind:'force_decrease',side,sector:group.sector,before:prior.live,after:live,note:'Снижение численности на поле; причина проверяется по событиям.'})
   const lastProgress=!prior||progress>prior.progress+.5?t:prior.lastProgress
   work.observations[key]={initial:prior?.initial??live,live,progress:Math.max(progress,prior?.progress??0),lastProgress,maxStall:Math.max(prior?.maxStall??0,t-lastProgress),hp,gunLostAt:hp===0?prior?.gunLostAt??t:prior?.gunLostAt,maxRearThreat:Math.max(prior?.maxRearThreat??0,rearThreat)}
  }
  if(work.moments.length>80){work.omittedMoments=(work.omittedMoments??0)+work.moments.length-80;work.moments=work.moments.slice(-80)}

 }
 work.events+=events.length
 // Keep exact references to decisive moments; the full tape remains paginated.
 for(const e of events)if(work.moments.length<30&&/art|gun|loss|decision/.test(String(e.kind??e.type)))work.moments.push({seconds:e.seconds,kind:e.kind??e.type,side:e.side,detail:e.label??e.to??e.payload})
}
export function reviewTactic(plan:TacticalPlan,trace:any,work:any){
 const events=Array.isArray(trace?.events)?trace.events:[],blocked=events.filter((e:any)=>e.status==='blocked'),ordered=events.filter((e:any)=>e.status==='ordered'),reached=events.filter((e:any)=>e.status==='reached')
 const identity=events.every((e:any)=>e.planId===plan.id&&e.version===plan.version)
 const branch=plan.branches.find(b=>blocked.filter((e:any)=>e.branch===b.id).length>=3)
 const next=structuredClone(plan),observation=work.observations?.[`${trace?.sector??0}:${trace?.side??'red'}`]
 let change='Редакция сохранена: недостаточно наблюдений для конкретного изменения.'
 if(identity&&branch&&ordered.length&&work.frames>1&&!trace?.dropped){const b=next.branches.find(b=>b.id===branch.id)!;b.depth=Math.max(3,b.depth-1);b.cooldown=Math.min(30,b.cooldown+2);b.fallback='alternate';change=`«${b.name}»: приблизить промежуточную цель до глубины ${b.depth}, повторять не чаще ${b.cooldown} с, проверять соседний проход. Это гипотеза для следующего боя.`}
 if(identity&&!branch&&events.length&&work.frames>1&&!trace?.dropped&&observation){
  if(observation.gunLostAt!==undefined){const b=next.branches.find(b=>b.when==='rear');if(b){b.cooldown=Math.max(2,b.cooldown-1);b.percent=Math.min(70,b.percent+5);change=`После потери орудия в ${Math.round(observation.gunLostAt)} с: проверить более ранний перехват, интервал ${b.cooldown} с и ${b.percent}% доступной группы. Причина потери требует сопоставления с огнём и приказами.`}}
  else if(observation.maxStall>=30){const b=next.branches.find(b=>b.when==='stalled');if(b){b.threshold=Math.max(8,b.threshold-2);b.axis=b.axis<5?8:1;change=`Пауза продвижения достигла ${Math.round(observation.maxStall)} с: проверяем смену направления через ${b.threshold} с без продвижения. Это опытная редакция, а не подтверждённый рост силы.`}}
 }
 if(!change.startsWith('Редакция')&&JSON.stringify(next.branches)===JSON.stringify(plan.branches))change='Редакция сохранена: предложенные параметры уже действуют.'
 return {next:change.startsWith('Редакция')?undefined:next,summary:`Принятых приказов: ${ordered.length}; достигнутых целей: ${reached.length}; недоступных действий: ${blocked.length}. ${trace?.dropped?'Часть журнала не сохранилась. ':''}${!identity?'Бой проведён на другой редакции; текущая тактика не переписывается. ':''}${change}`,ordered:ordered.length,reached:reached.length,blocked:blocked.length}
}
/** Repair old completed reviews whose separate execution tape never reached the
 * registry. Receipt metadata is resumable; original evidence/status/time remain
 * untouched. This path reads saved reports and never advances a match. */
export async function backfillTacticalExecutionReceipts(db:any,uid:string,now=Date.now(),deadline=Date.now()+1000){
 let checked=0,waiting=0
 if(Date.now()>=deadline-100)return {checked,waiting}
 const available=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='development_tasks'").first()
 if(!available)return {checked,waiting}
 const rows=(await db.prepare(`SELECT r.id,r.mode,r.payload FROM tactical_reviews r
  WHERE r.uid=? AND r.status='done' AND COALESCE(json_extract(r.payload,'$.executionReceipt.revision'),0)<1
  AND COALESCE(json_extract(r.payload,'$.executionReceipt.retryAt'),0)<=?
  AND EXISTS(SELECT 1 FROM development_tasks t WHERE t.uid=r.uid AND t.status IN ('applied','observed')
   AND json_extract(t.payload,'$.problemType')='tactical-plan'
   AND json_extract(t.payload,'$.sourceMode')=r.mode
   AND json_extract(t.payload,'$.appliedVersionId') IS NOT NULL
   AND json_extract(t.payload,'$.observation.tactic.version') IS NULL
   AND COALESCE(json_extract(r.payload,'$.evidence.finishedAt'),json_extract(r.payload,'$.evidence.result.completedAt'),r.at)>=COALESCE((SELECT MIN(e.at) FROM institutional_events e WHERE e.uid=t.uid AND e.task_id=t.id AND e.event_type='TACTIC_APPLIED'),t.updated_at))
  ORDER BY r.at ASC,r.id ASC LIMIT 2`).bind(uid,now).all()).results??[]
 for(const row of rows){
  if(Date.now()>=deadline-100)break
  const work=JSON.parse(row.payload),prior=work.executionReceipt,firstCheckedAt=prior?.firstCheckedAt??now
  let unavailable=false
  try{
   const report=await fullTacticalReport(db,uid,work.evidence),trace=report?.tacticalExecution
   if(!report||!trace||typeof trace!=='object'||Array.isArray(trace))unavailable=true
   else await observeDevelopmentReport(db,uid,report,row.id,work.evidence.visual?.ref??null,now,row.mode,developmentReportSource(work.evidence.source))
  }catch{unavailable=true}
  checked++
  if(unavailable){
   waiting++;const attempts=Number(prior?.attempts??0)+1
   work.executionReceipt={revision:0,state:'waiting',firstCheckedAt,checkedAt:now,attempts,retryAt:now+Math.min(86400000,60000*2**Math.min(11,attempts-1))}
  }else work.executionReceipt={revision:1,state:'checked',firstCheckedAt,checkedAt:now}
  await db.prepare("UPDATE tactical_reviews SET payload=? WHERE uid=? AND id=? AND status='done' AND payload=?").bind(JSON.stringify(work),uid,row.id,row.payload).run()
 }
 return {checked,waiting}
}

export async function processTacticalReviews(db:any,uid:string,env?:any,deadline=Date.now()+6000,options:{requireBackground?:boolean}={}){
 if(Date.now()>=deadline-100)return
 await backfillDevelopmentHistory(db,uid,Date.now())
 await discoverTacticalReports(db,uid)
 const rows=(await db.prepare("SELECT id,mode,payload FROM tactical_reviews WHERE uid=? AND status IN ('pending','reading') ORDER BY at ASC LIMIT 2").bind(uid).all()).results??[]
 for(const row of rows){if(Date.now()>=deadline-100)break;const account=await db.prepare('SELECT payload FROM academy_accounts WHERE uid=?').bind(uid).first(),preferences=account?JSON.parse(account.payload):null;if(options.requireBackground&&(!preferences?.background||preferences?.institutionPolicies?.academy?.enabled===false))return;if(preferences?.institutionPolicies?.[row.mode==='brigade'?'staff':'academy']?.enabled===false){await db.prepare('UPDATE tactical_reviews SET at=? WHERE uid=? AND id=?').bind(Date.now(),uid,row.id).run();continue}let work=JSON.parse(row.payload),done=false,waiting=false
  // Resolve a single owner-bound generation per batch, including mirrored
  // Firebase/device tapes. Never splice a promoted recording onto an old scan.
  const opened=!work.evidence.visual&&work.evidence.report?.id&&env?.REPLAYS?reviewTape(db,env,uid,work.evidence):undefined
  if(opened){
   const tape=await opened
   if(tape&&work.cursor>0&&work.replayRevision!==tape.revision)work={evidence:work.evidence,cursor:0,frames:0,events:0,first:null,last:null,gaps:0,moments:[]}
   if(tape)work.replayRevision=tape.revision
  }
  for(let i=0;i<4&&Date.now()<deadline-100;i++){const page=await tacticalReplayPage(db,env,uid,work.evidence,work.cursor,opened);if(page.waiting){waiting=true;break}scanReplayBlock(work,page.block);work.cursor=page.next;work.recovered||=page.recovered;done=!!page.done;if(done)break}
  if(!done){await db.prepare('UPDATE tactical_reviews SET status=?,payload=?,at=? WHERE uid=? AND id=? AND payload=?').bind(waiting?'pending':'reading',JSON.stringify(work),Date.now(),uid,row.id,row.payload).run();continue}
  const plans=await readTacticalPlans(db,uid),e=work.evidence,full=e.source==='championship'?undefined:await fullTacticalReport(db,uid,e),traces=e.traces??full?.tacticalExecution??{}
  for(const [commander,trace] of Object.entries(traces)){if(!validTacticalCommander(commander))continue
   const drill=tacticalTrainingNeed(trace,work)
   if(drill)await queueTacticalDrill(db,uid,`tactical-drill:${row.id}:${commander}`,commander,row.mode,row.id,drill)
   const prior=await db.prepare('SELECT id FROM tactical_journal WHERE uid=? AND id=?').bind(uid,`review:${row.id}:${commander}`).first();if(prior){await db.prepare('INSERT OR IGNORE INTO tactical_coaching(uid,id,battle_id,commander,mode,status,at) VALUES(?,?,?,?,?,?,?)').bind(uid,`coaching:${row.id}:${commander}`,row.id,commander,row.mode,'pending',Date.now()).run();continue}
   if(!full&&e.source!=='championship')continue
   const plan=plans.find(p=>p.commander===commander&&p.mode===row.mode&&p.mapId===e.mapId)??plans.find(p=>p.commander===commander&&p.mode===row.mode&&p.mapId==='any');if(!plan)continue
   const offer=scoutObservationProposal(plan,trace,work,row.id)
   if(offer&&preferences?.background&&preferences.trainingAuthority!=='respect_orders'&&preferences.institutionPolicies?.academy?.enabled!==false){
    await submitTacticalCandidate(db,uid,offer,Date.now(),offer.evidence)
   }
   const result=reviewTactic(plan,trace,work),head=row.mode==='brigade'?'Глава Генштаба':'Глава Академии'
   // A full tape supports a hypothesis, not non-regression proof. Keep the
   // currently assigned plan stable while an independent drill is evaluated.
   await journal(db,uid,`review:${row.id}:${commander}`,commander,row.mode,{kind:'review',actor:head,battleId:row.id,source:e.source,visual:e.visual?{ref:e.visual.ref,seasonId:e.seasonId,index:e.index}:undefined,title:e.title,text:result.summary+(result.next?' Предложение сохранено для проверки. Действующая редакция не изменена.':''),proposal:result.next?{...result.next,status:'experimental'}:undefined,coverage:{frames:work.frames,events:work.events,first:work.first,last:work.last,gaps:work.gaps,recovered:!!work.recovered},moments:work.moments,observations:work.observations,omittedMoments:work.omittedMoments??0,trace,planVersion:plan.version})
   await journal(db,uid,`account:${row.id}:${commander}`,commander,row.mode,{kind:'commander-report',actor:'Командир · по журналу исполнения',battleId:row.id,text:`Выполнены цели: ${result.reached}. Приказы, принятые движком: ${result.ordered}. Заблокированные попытки: ${result.blocked}. Это восстановление по записи, не записанная реплика во время боя.`})
   await db.prepare('INSERT OR IGNORE INTO tactical_coaching(uid,id,battle_id,commander,mode,status,at) VALUES(?,?,?,?,?,?,?)').bind(uid,`coaching:${row.id}:${commander}`,row.id,commander,row.mode,'pending',Date.now()).run()
  }
  const completedReport=await fullTacticalReport(db,uid,e)
  if(completedReport){
   await observeDevelopmentReport(db,uid,completedReport,row.id,e.visual?.ref??null,Date.now(),row.mode,developmentReportSource(e.source))
   await observeTacticalReport(db,uid,row.id,row.mode,completedReport,Date.now(),{env})
   if(completedReport.tacticalExecution)work.executionReceipt={revision:1,state:'checked',firstCheckedAt:Date.now(),checkedAt:Date.now()}
  }
  await db.prepare('UPDATE tactical_reviews SET status=?,payload=? WHERE uid=? AND id=? AND payload=?').bind('done',JSON.stringify(work),uid,row.id,row.payload).run()
 }
 await backfillTacticalExecutionReceipts(db,uid,Date.now(),deadline)
 await syncTacticalTrainingReceipts(db,uid)
 await processTacticalCoaching(db,uid,env,undefined,{deadline,requireBackground:options.requireBackground})
}

/** One persisted discussion per work quantum. Existing daily AI budget remains
 * authoritative; a budget pause never disables local plans or loses a task. */
export async function processTacticalCoaching(db:any,uid:string,env?:any,fetcher?:typeof fetch,options:{deadline?:number;requireBackground?:boolean}={}){
 // Leave time to persist the answer/receipt before releasing the account lease.
 // An expired quantum never claims a coaching task or starts a paid request.
 const deadline=Math.min(Date.now()+90000,options.deadline??Infinity),modelDeadline=deadline-1000,minimumCallMs=options.requireBackground?8000:1500
 // Ordinary in-game work has a six-second envelope. The stricter minimum is
 // only for a new native-scheduler model call; a saved final answer can commit
 // in a shorter quantum without purchasing another response.
 if(!env?.OPENAI_API_KEY||Date.now()>=modelDeadline-1500)return
 const now=Date.now(),account=await db.prepare('SELECT payload FROM academy_accounts WHERE uid=?').bind(uid).first(),settings=account?JSON.parse(account.payload):{}
 if(options.requireBackground&&(!settings.background||settings.institutionPolicies?.academy?.enabled===false))return
 const academy=settings.institutionPolicies?.academy?.enabled!==false,staff=settings.institutionPolicies?.staff?.enabled!==false
 const task=await db.prepare("SELECT * FROM tactical_coaching WHERE uid=? AND status!='done' AND lease_until<=? AND mode IN (?,?) ORDER BY at ASC LIMIT 1").bind(uid,now,academy?'battalion':'disabled',staff?'brigade':'disabled').first();if(!task)return
 env=await withPlayerLanguage(env,db,uid)
 const claim=await db.prepare("UPDATE tactical_coaching SET status='running',lease_until=?,attempts=attempts+1 WHERE uid=? AND id=? AND lease_until<=? AND status!='done'").bind(now+120000,uid,task.id,now).run();if(!claim.meta?.changes)return
 const attempt=Number(task.attempts??0)+1,lease=now+120000
 const owns=async()=>!!await db.prepare("SELECT id FROM tactical_coaching WHERE uid=? AND id=? AND attempts=? AND lease_until=? AND status='running' AND lease_until>?").bind(uid,task.id,attempt,lease,Date.now()).first()
 const canContinue=async()=>{
  const row=await db.prepare('SELECT payload FROM academy_accounts WHERE uid=?').bind(uid).first(),latest=row?JSON.parse(row.payload):{}
  if(latest.institutionPolicies?.[task.mode==='brigade'?'staff':'academy']?.enabled===false||options.requireBackground&&(!latest.background||latest.institutionPolicies?.academy?.enabled===false)||!await owns())throw Object.assign(new Error('Фоновый разбор приостановлен.'),{status:409,code:'AI_WORK_PAUSED'})
 }
 const savedJournal=(db:any,uid:string,id:string,commander:string,mode:string,payload:any)=>db.prepare("INSERT OR IGNORE INTO tactical_journal(uid,id,commander,mode,at,payload) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tactical_coaching WHERE uid=? AND id=? AND attempts=? AND lease_until=? AND status='running' AND lease_until>?)").bind(uid,id,commander,mode,Date.now(),JSON.stringify(payload),uid,task.id,attempt,lease,Date.now())
 const continuation={
  async read(){const row=await db.prepare('SELECT payload FROM tactical_coaching_continuations WHERE uid=? AND id=?').bind(uid,task.id).first();return row?JSON.parse(row.payload):null},
  async save(value:any){
   const payload=JSON.stringify(value);if(new TextEncoder().encode(payload).length>TACTICAL_CONTINUATION_MAX_BYTES)throw Object.assign(new Error('Разбор превышает предел рабочего шага.'),{status:413,code:'AI_CONTINUATION_LIMIT'})
   const fence="SELECT 1 FROM tactical_coaching WHERE uid=? AND id=? AND attempts=? AND lease_until=? AND status='running' AND lease_until>?"
   const saved=await db.prepare(`INSERT INTO tactical_coaching_continuations(uid,id,payload,updated_at) SELECT ?,?,?,? WHERE EXISTS(${fence}) ON CONFLICT(uid,id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at WHERE EXISTS(${fence})`).bind(uid,task.id,payload,Date.now(),uid,task.id,attempt,lease,Date.now(),uid,task.id,attempt,lease,Date.now()).run()
   if(!saved.meta?.changes)throw Object.assign(new Error('Рабочий шаг уже завершён.'),{status:409,code:'AI_WORK_PAUSED'})
  },
 }
 try{
  const record=await db.prepare('SELECT payload FROM tactical_reviews WHERE uid=? AND id=?').bind(uid,task.battle_id).first(),work=JSON.parse(record.payload)
  const entries=(await db.prepare('SELECT payload FROM tactical_journal WHERE uid=? AND commander=? AND mode=? AND id NOT IN (?,?) ORDER BY at DESC LIMIT 6').bind(uid,task.commander,task.mode,task.id+':head',task.id+':commander').all()).results.map((r:any)=>{const h=JSON.parse(r.payload);return {actor:h.actor,text:h.text,title:h.title,battleId:h.battleId,moments:h.moments,observations:h.observations,coverage:h.coverage}})
  const plans=await readTacticalPlans(db,uid),plan=plans.find(p=>p.commander===task.commander&&p.mode===task.mode&&p.mapId===work.evidence.mapId)??plans.find(p=>p.commander===task.commander&&p.mode===task.mode&&p.mapId==='any')!
  const prior=await db.prepare('SELECT payload FROM tactical_journal WHERE uid=? AND id=?').bind(uid,task.id+':head').first()
  if(!prior){
   const savedCandidates=await readTacticalCandidates(db,uid,task.commander,task.mode)
   const tape=work.evidence.report?.id&&env?.REPLAYS?await reviewTape(db,env,uid,work.evidence):undefined
   const evidenceIdentity={evidence:work.evidence,replayRevision:tape?.revision??work.replayRevision??null}
   const result=await discussTactics({env:{...env,DB:db},fetcher,deadline:modelDeadline,canContinue,minimumCallMs,continuation,evidenceIdentity,development:savedCandidates,text:'Игрок поручил автоматический разбор каждого боя. Обобщите с командиром конкретные развилки: условие, приказ, наблюдаемое действие и последствие. Если материалы обосновывают проверяемую гипотезу, сохраните предложение схемы и назначьте одно конкретное внутреннее упражнение из каталога. Не назначайте опытную схему в бою автоматически: действующая редакция сохраняется. Улучшением считается только принятое парное испытание соответствующего поведения, без ухудшения прежних навыков. В режиме комбрига отдельно проверьте прикрытие тыла и реакцию на обход; не переносите ответственность между районами.',plan,dossier:entries,catalog:[{battleId:task.battle_id,title:work.evidence.title,coverage:{frames:work.frames,first:work.first,last:work.last,gaps:work.gaps}}],inspect:(selection:any)=>{if(selection.battleId!==task.battle_id)fail(400,'Разбор относится к выбранному бою.');return inspectTacticalEvidence(db,env,uid,{...selection,...(tape?.revision?{revision:tape.revision}:{})})}})
   await canContinue()
   let proposal:TacticalPlan|undefined
   if(result.proposal){proposal=validateTactic(JSON.parse(result.proposal));if(proposal.commander!==task.commander||proposal.mode!==task.mode||proposal.mapId!==plan.mapId)fail(400,'Предложение адресовано другому командиру.');proposal={...proposal,status:'experimental'}}
   const drill=requestedDrill(result.training)
   if(drill)await queueTacticalDrill(db,uid,`tactical-drill:${task.battle_id}:${task.commander}`,task.commander,task.mode,task.battle_id,drill)
   // Both voices commit together; a crash cannot leave a lone head message
   // that skips the commander's reply on the next attempt.
   await db.batch([
    savedJournal(db,uid,task.id+':head',task.commander,task.mode,{kind:'automatic-discussion',actor:task.mode==='brigade'?'Глава Генштаба':'Глава Академии',battleId:task.battle_id,title:work.evidence.title,text:gameLocalizedText(env,'Действующая редакция сохранена. ','Чинну редакцію збережено. ','The current revision is unchanged. ')+String(result.head).slice(0,8000),proposal}),
    savedJournal(db,uid,task.id+':commander',task.commander,task.mode,{kind:'automatic-discussion',actor:'Командир · послебоевой разбор',battleId:task.battle_id,text:String(result.commander).slice(0,8000)}),
   ])
  }
  await db.batch([
   db.prepare("UPDATE tactical_coaching SET status='done',lease_until=0,error=NULL WHERE uid=? AND id=? AND attempts=? AND lease_until=? AND lease_until>?").bind(uid,task.id,attempt,lease,Date.now()),
   db.prepare("DELETE FROM tactical_coaching_continuations WHERE uid=? AND id=? AND EXISTS(SELECT 1 FROM tactical_coaching WHERE uid=? AND id=? AND attempts=? AND status='done' AND lease_until=0)").bind(uid,task.id,uid,task.id,attempt),
  ])
 }catch(e){const budget=(e as any).status===429,expired=['AI_WORK_DEADLINE','AI_WORK_PAUSED'].includes((e as any).code);await db.prepare("UPDATE tactical_coaching SET status='pending',lease_until=?,error=? WHERE uid=? AND id=? AND attempts=? AND lease_until=?").bind(budget?(Math.floor(now/86400000)+1)*86400000:now+(expired?60000:600000),budget?'Ожидает следующего дневного бюджета ИИ':'Ответ не сохранён; будет повторная попытка',uid,task.id,attempt,lease).run()}
}
/** Local receipts and the model's answer must use the same selected language.
 * These are new conversation entries; historic messages remain unchanged. */
export function tacticalReplyReceipt(env:any,version:number|undefined,submitted:boolean):string{
 return version!==undefined
  ?gameLocalizedText(env,`Редакция ${version} назначена следующему бою.\n`,`Редакцію ${version} призначено на наступний бій.\n`,`Revision ${version} is assigned to the next battle.\n`)
  :submitted?gameLocalizedText(env,'Предложенная схема сохранена для парной проверки. Действующая редакция сохранена; принятие ещё не подтверждено.\n','Запропоновану схему збережено для парної перевірки. Чинну редакцію збережено; прийняття ще не підтверджено.\n','The proposed plan is saved for paired testing. The current revision is unchanged; acceptance is not yet confirmed.\n')
  :gameLocalizedText(env,'Назначение тактики не изменено.\n','Призначення тактики не змінено.\n','The assigned tactic is unchanged.\n')
}
export async function handleTactics({db,uid,body,request,env,fetcher,waitUntil,canCommit}:any){
 if(request.method==='POST'&&body?.action==='replay-playback')return readBrigadeReplayPlayback(db,env,uid,body)
 await tacticalTables(db)
 const url=new URL(request.url),commander=body?.commander??url.searchParams.get('commander')??'enemy:4',mode=body?.mode??url.searchParams.get('mode')??'battalion'
 if(!validTacticalCommander(commander)||!['battalion','brigade'].includes(mode))fail(400,'Выберите командира и режим.')
 if(request.method==='POST'){
  if(['replay-chunk','replay-finish','replay-status'].includes(body.action)){
   if(!env?.REPLAYS)fail(503,'Архив временно недоступен.')
   if(!validReportId(body.id)||!/^[-\w]{3,100}$/.test(body.generation??''))fail(400,'Неверная запись.')
   const mirror=body.archiveSource!==undefined
   if(mirror&&!['reports','enemy-reports'].includes(body.archiveSource))fail(400,'Неверная ссылка на отчёт.')
   const table=body.archiveSource==='enemy-reports'?'enemy_battle_reports':'brigade_reports'
   const ownerReport=await db.prepare(`SELECT id FROM ${table} WHERE uid=? AND id=?`).bind(uid,body.id).first();if(!ownerReport)fail(404,'Сначала сохраните отчёт этого боя.')
   const prefix=mirror?`academy-replays/${encodeURIComponent(uid)}/${body.archiveSource}/${body.id}/`:`tactics/${encodeURIComponent(uid)}/${body.id}/`
   if(body.action==='replay-status'){
    const object=await env.REPLAYS.get(prefix+'manifest'),m=object?await object.json():null
    // The same owner-bound reader used by the chat resolves native training,
    // mirrored tapes and finished online rooms. A local copy is not required.
    const reader=academyArchiveReader(db,env,uid),ref={source:body.archiveSource??'reports',id:body.id}
    const page=await reader.inspect({kind:'replay-info',...ref})
    const battle=mirror?(await reader.describe(ref)).battle:undefined
    const available=page.available!==false&&page.chunks>0
    return {saved:m?.generation===body.generation,available,complete:available&&page.complete===true,...(battle&&(battle.id!==ref.id||battle.mode!==(ref.id.startsWith('TRAIN-')?'training':'online'))?{battle}:{})}
   }
   if(body.action==='replay-chunk'){
    if(!Number.isSafeInteger(body.index)||body.index<0||body.index>4095||!Array.isArray(body.block?.frames)||!body.block.frames.length||body.block.frames.length>100||!Array.isArray(body.block.events)||body.block.events.length>10000||body.block.frames.some((f:any)=>!Number.isFinite(f.seconds)||f.seconds<0))fail(400,'Некорректный блок.')
    const key=prefix+body.generation+'/'+body.index,serialized=JSON.stringify(body.block),prior=await env.REPLAYS.get(key)
    if(prior&&await prior.text()!==serialized)fail(409,'Сохранённый блок нельзя переписать.')
    if(!prior){
     const created=await env.REPLAYS.put(key,serialized,{onlyIf:{etagDoesNotMatch:'*'}})
     if(created===null&&(await (await env.REPLAYS.get(key))?.text())!==serialized)fail(409,'Сохранённый блок нельзя переписать.')
    }
   }else{
    if(!Number.isSafeInteger(body.chunks)||body.chunks<1||body.chunks>4096||!Number.isFinite(body.duration)||body.duration<0||!Number.isFinite(body.start)||body.start<0)fail(400,'Некорректная запись.')
    for(let n=0;n<body.chunks;n+=20){const heads=await Promise.all(Array.from({length:Math.min(20,body.chunks-n)},(_,i)=>env.REPLAYS.head(prefix+body.generation+'/'+(n+i))));if(heads.some(h=>!h))fail(409,'Не все блоки доставлены.')}
    const metadata=body.metadata
    if(metadata!==undefined&&(typeof metadata!=='object'||metadata===null||Array.isArray(metadata)||'frames' in metadata||'events' in metadata||typeof metadata.authoritative!=='boolean'||metadata.durationSeconds!==body.duration||JSON.stringify(metadata).length>1500000))fail(400,'Неверное описание повтора.')
    if(metadata?.playback!==undefined&&(!validBrigadeReplayHeader(metadata.playback,body.id)||metadata.playback.startSeconds!==body.start||metadata.playback.durationSeconds!==body.duration||['droppedFrames','droppedEvents','droppedCommands'].some(k=>metadata.playback[k]!==metadata[k])))fail(400,'Описание поля не соответствует записи.')
    const manifest=JSON.stringify({generation:body.generation,chunks:body.chunks,duration:body.duration,start:body.start,...(metadata?{metadata}:{})})
    if(mirror){
     const current=await env.REPLAYS.get(prefix+'manifest'),prior=current?await current.json():null
     const partial=prior&&(Number(prior.start)>0||prior.metadata?.authoritative===false||prior.metadata?.recoveredFromSeconds!==undefined||['droppedFrames','droppedEvents','droppedCommands'].some(k=>Number(prior.metadata?.[k]??0)>0))
     const complete=metadata?.authoritative===true&&metadata.recoveredFromSeconds===undefined&&body.start===0&&['droppedFrames','droppedEvents','droppedCommands'].every(k=>metadata[k]===undefined||metadata[k]===0)
     if(!current||partial&&complete&&prior.metadata?.mapId===metadata.mapId&&prior.start>=body.start&&prior.duration<=body.duration){
      const published=await env.REPLAYS.put(prefix+'manifest',manifest,{onlyIf:current?{etagMatches:current.etag}:{etagDoesNotMatch:'*'}})
      if(published===null)fail(409,'Запись обновилась. Откройте сохранённый повтор повторно.')
     }
     else if(prior?.generation!==body.generation)return {saved:false,retained:true,available:true,complete:false}
    }else {
     const current=await env.REPLAYS.get(prefix+'manifest'),prior=current?await current.json():null
     if(prior){
      const priorComplete=prior.start===0&&prior.metadata?.authoritative===true&&prior.metadata?.recoveredFromSeconds===undefined&&['droppedFrames','droppedEvents','droppedCommands'].every(k=>(prior.metadata?.[k]??0)===0)
      const nextComplete=body.start===0&&metadata?.authoritative===true&&metadata?.recoveredFromSeconds===undefined&&['droppedFrames','droppedEvents','droppedCommands'].every(k=>(metadata?.[k]??0)===0)
      if(priorComplete&&!nextComplete)fail(409,'Полный облачный повтор сохранён. Неполная копия не может его заменить.')
      if(prior.metadata?.playback&&!metadata?.playback)fail(409,'Полный облачный повтор сохранён. Обновите игру перед повторным переносом.')
      if(prior.metadata?.playback&&(JSON.stringify(prior.metadata.playback.config)!==JSON.stringify(metadata.playback.config)||JSON.stringify(prior.metadata.playback.mapIds)!==JSON.stringify(metadata.playback.mapIds)))fail(409,'Описание другого поля не может заменить сохранённый повтор.')
      if(priorComplete&&prior.metadata?.dataGeneration&&metadata?.dataGeneration!==prior.metadata.dataGeneration)fail(409,'Локальная запись отличается от полного облачного повтора. Исходный архив сохранён.')
      if(!prior.metadata?.playback&&metadata?.playback&&/^v2-/.test(prior.generation)&&metadata.dataGeneration!==prior.generation)fail(409,'Локальная запись отличается от облачной. Исходный архив сохранён.')
     }
     const published=await env.REPLAYS.put(prefix+'manifest',manifest,{onlyIf:current?{etagMatches:current.etag}:{etagDoesNotMatch:'*'}})
     if(published===null)fail(409,'Повтор обновился. Повторите перенос записи.')
    }
    waitUntil?.(processTacticalReviews(db,uid,env).catch(()=>{}))
   }
   return {saved:true}
  }
  if((body.action==='save'||body.action==='verify')&&isWorkshopMapId(body.plan?.mapId)){
   if(body.plan.commander!==commander||body.plan.mode!==mode)fail(400,'Адресат плана не совпадает с досье.')
   validateTactic(body.plan)
   await pinTacticMap(db,uid,body.plan.mapId,body.workshopPublication)
  }
  if(body.action==='verify')await submitTacticalCandidate(db,uid,body)
  else if(body.action==='save'){if(body.plan?.commander!==commander||body.plan?.mode!==mode)fail(400,'Адресат плана не совпадает с досье.');await saveTacticalPlan(db,uid,body.plan,body.expected)}
  else if(body.action==='chat'){
   if(typeof body.text!=='string'||!body.text.trim()||body.text.length>4000||!/^[-\w]{8,100}$/.test(body.requestId??''))fail(400,'Напишите вопрос или приказ до 4000 знаков.')
   const id=body.requestId,existing=await db.prepare('SELECT payload FROM tactical_journal WHERE uid=? AND id=?').bind(uid,id+':answer').first()
   if(!existing){
    if(!env?.OPENAI_API_KEY)fail(503,'Связь с ИИ не настроена. Редактор и исполнение тактик доступны.')
    await journal(db,uid,id+':question',commander,mode,{kind:'chat',actor:'Игрок',text:body.text})
    const plans=await readTacticalPlans(db,uid),plan=plans.find(p=>p.commander===commander&&p.mode===mode&&p.mapId===(body.mapId??'any'))??defaultTactic(commander,mode,body.mapId??'any')
    const rows=(await db.prepare('SELECT payload FROM tactical_journal WHERE uid=? AND commander=? AND mode=? ORDER BY at DESC LIMIT 12').bind(uid,commander,mode).all()).results??[]
    const catalog=(await db.prepare('SELECT id,payload FROM tactical_reviews WHERE uid=? AND mode=? ORDER BY at DESC LIMIT 20').bind(uid,mode).all()).results.map((r:any)=>{const w=JSON.parse(r.payload);return {battleId:r.id,source:w.evidence.source,title:w.evidence.title,chunks:w.evidence.visual?.chunks,coverage:{frames:w.frames,first:w.first,last:w.last}}})
    if(body.reportId&&!catalog.some((r:any)=>r.battleId===body.reportId&&r.source===body.reportSource)){const source=body.reportSource;if(!['reports','enemy-reports'].includes(source))fail(400,'Выберите отчёт.');const full=await fullTacticalReport(db,uid,{source,report:{id:body.reportId}});if(!full)fail(404,'Отчёт не найден.');await enqueueTacticalReview(db,uid,body.reportId,source==='reports'&&full.count!==1?'brigade':'battalion',{report:{id:body.reportId},title:full.title,source});catalog.unshift({battleId:body.reportId,source,title:full.title})}
    const savedCandidates=await readTacticalCandidates(db,uid,commander,mode)
    const result=await discussTactics({env:{...env,DB:db},fetcher,development:savedCandidates,archiveInspect:academyArchiveReader(db,env,uid).inspect,text:body.text,plan,catalog,dossier:rows.map((r:any)=>{const h=JSON.parse(r.payload);return {actor:h.actor,text:h.text,battleId:h.battleId,title:h.title,coverage:h.coverage,moments:h.moments,observations:h.observations,planVersion:h.planVersion}}),inspect:(selection:any)=>inspectTacticalEvidence(db,env,uid,selection)})
    if(canCommit&&!await canCommit())return {canceled:true}
    let proposal:TacticalPlan|undefined
    if(result.proposal)try{proposal=validateTactic(JSON.parse(result.proposal));if(proposal.commander!==commander||proposal.mode!==mode||proposal.mapId!==plan.mapId)proposal=undefined}catch{}
    const intent=tacticalChatIntent(body.text),drill=requestedDrill(result.training)
    let applied:TacticalPlan|undefined,planSubmitted=false
    if(proposal&&intent==='assign'&&result.assign===true)applied=await saveTacticalPlan(db,uid,proposal,plan.version,'player',id)
    if(proposal&&(intent==='test'||intent==='train'&&!drill)){
     await submitTacticalCandidate(db,uid,{plan:proposal,commander,mode,expected:plan.version,requestId:id,reportId:body.reportId,reportSource:body.reportSource});planSubmitted=true
    }
    const training=intent&&!applied&&!planSubmitted&&drill?await queueTacticalDrill(db,uid,`tactical-drill:chat:${id}`,commander,mode,body.reportId,drill,true):undefined
    const receipt=training?.status==='queued'?gameLocalizedText(env,'Упражнение в очереди. Результат ещё не подтверждён.\n','Вправу поставлено в чергу. Результат ще не підтверджено.\n','The drill is queued. No improvement is confirmed yet.\n')
     :training?.status==='waiting'?gameLocalizedText(env,'Задание сохранено и ждёт места в очереди.\n','Завдання збережено, воно очікує місця в черзі.\n','The drill is saved and waiting for a queue slot.\n')
     :intent&&!applied&&!planSubmitted&&!training?gameLocalizedText(env,'Проверка не запущена. Укажите навык и командира или предложите изменённую схему.\n','Перевірку не розпочато. Вкажіть навичку й командира або запропонуйте змінену схему.\n','No test started. Specify the skill and commander or propose a revised plan.\n'):''
    await journal(db,uid,id+':answer',commander,mode,{kind:'chat',actor:mode==='brigade'?'Глава Генштаба':'Глава Академии',training,text:tacticalReplyReceipt(env,applied?.version,planSubmitted)+receipt+String(result.head).slice(0,8000),proposal:applied?undefined:proposal})
    await journal(db,uid,id+':commander',commander,mode,{kind:'chat',actor:'Командир',text:String(result.commander).slice(0,8000)})
   }
  }else if(body.action==='work'){await processTacticalCandidates(db,uid,Date.now(),{env});await processTacticalReviews(db,uid,env)}
  else fail(400,'Неизвестное действие.')
 }
 if(request.method==='GET'&&url.searchParams.has('candidate'))return readTacticalCandidateEvidence(db,uid,commander,mode,url.searchParams.get('candidate')!,Number(url.searchParams.get('pair')??0),env)
 if(request.method==='GET'&&url.searchParams.has('evidence'))return inspectTacticalEvidence(db,env,uid,JSON.parse(url.searchParams.get('evidence')!))
 const plans=await readTacticalPlans(db,uid),cursor=url.searchParams.get('before'),[time,beforeId]=cursor?.includes(':')?[cursor.slice(0,cursor.indexOf(':')),cursor.slice(cursor.indexOf(':')+1)]:[cursor??String(Number.MAX_SAFE_INTEGER),''],before=Number(time)
 if(!Number.isFinite(before))fail(400,'Некорректная страница.')
 const history=(await db.prepare('SELECT id,at,payload FROM tactical_journal WHERE uid=? AND commander=? AND mode=? AND (at<? OR (at=? AND id<?)) ORDER BY at DESC,id DESC LIMIT 50').bind(uid,commander,mode,before,before,beforeId).all()).results??[]
 const reviews=(await db.prepare('SELECT id,status,payload FROM tactical_reviews WHERE uid=? AND mode=? AND status!=? ORDER BY at DESC LIMIT 20').bind(uid,mode,'done').all()).results??[]
 const coaching=(await db.prepare("SELECT id,error,status FROM tactical_coaching WHERE uid=? AND mode=? AND commander=? AND status!='done' ORDER BY at ASC LIMIT 20").bind(uid,mode,commander).all()).results??[]
 waitUntil?.(processTacticalReviews(db,uid,env).catch(()=>{}))
 return {commander,mode,candidates:await readTacticalCandidates(db,uid,commander,mode),plans:plans.filter(p=>p.commander===commander&&p.mode===mode),history:history.map((r:any)=>({id:r.id,at:r.at,...JSON.parse(r.payload)})),next:history.length===50?`${history.at(-1).at}:${history.at(-1).id}`:null,pending:[...reviews.map((r:any)=>{const w=JSON.parse(r.payload);return {id:r.id,status:r.status,title:w.evidence.title,frames:w.frames}}),...coaching.map((r:any)=>({id:r.id,status:'discussion',title:r.error??'Обсуждение с командиром ожидает очереди',frames:0}))],lessons:'internal'}
}

async function fullTacticalReport(db:any,uid:string,e:any){
 // Championship storage separates the potentially large execution journal from
 // the result. Rejoin the saved fields for inspection and execution receipts;
 // the result alone cannot prove that an assigned tactic issued an order.
 if(e.source==='championship')return e.result?{...e.result,...(e.traces?{tacticalExecution:e.traces}:{})}:undefined
 if(!e.report?.id)return undefined
 const table=e.source==='enemy-reports'?'enemy_battle_reports':'brigade_reports'
 const row=await db.prepare(`SELECT payload FROM ${table} WHERE uid=? AND id=?`).bind(uid,e.report?.id).first()
 return row?await decodeStoredReport(row.payload):undefined
}

export async function inspectTacticalEvidence(db:any,env:any,uid:string,selection:any){
 if(!selection||typeof selection.battleId!=='string'||selection.battleId.length>200||!['report','replay'].includes(selection.kind)||!Number.isSafeInteger(selection.offset??0)||(selection.offset??0)<0)fail(400,'Укажите бой и страницу.')
 const row=await db.prepare('SELECT payload FROM tactical_reviews WHERE uid=? AND id=?').bind(uid,selection.battleId).first();if(!row)fail(404,'Бой не найден в вашем архиве.')
 const e=JSON.parse(row.payload).evidence,offset=selection.offset??0
 if(e.report?.id&&['reports','enemy-reports'].includes(e.source)){
  return academyArchiveReader(db,env,uid).inspect({...selection,source:e.source,id:e.report.id})
 }
 if(selection.kind==='replay'){
  const chunk=selection.chunk??0;if(!Number.isSafeInteger(chunk)||chunk<0||chunk>100000)fail(400,'Неверный блок.')
  const page=await tacticalReplayPage(db,env,uid,e,chunk);if(page.waiting)return {available:false,reason:'Полный повтор ещё не доставлен.'}
  const frames=page.block.frames??[],events=page.block.events??page.block.orders??[],count=Math.max(frames.length,events.length),size=3
  return {battleId:selection.battleId,kind:'replay',chunk,offset,frames:frames.slice(offset,offset+size),events:events.slice(offset,offset+size),next:offset+size<count?{...selection,offset:offset+size}:page.done?null:{...selection,chunk:page.next,offset:0},note:'Точные сохранённые данные; видимость во время боя проверяется отдельно.'}
 }
 let value=await fullTacticalReport(db,uid,e)??e.result,path=String(selection.path??'')
 if(path.length>300||path.split('.').some(k=>['__proto__','constructor','prototype'].includes(k)))fail(400,'Неверное поле.')
 for(const key of path?path.split('.'):[]){if(!value||!Object.hasOwn(value,key))fail(404,'Поле отсутствует в записи.');value=value[key]}
 if(Array.isArray(value)){let size=Math.min(8,value.length-offset);while(size>1&&JSON.stringify(value.slice(offset,offset+size)).length>14000)size--;return {path,offset,total:value.length,value:value.slice(offset,offset+size),next:offset+size<value.length?{...selection,offset:offset+size}:null}}
 if(value&&typeof value==='object')return {path,fields:Object.keys(value),note:'Укажите path нужного поля; каждое поле доступно полностью по страницам.'}
 if(typeof value==='string')return {path,value:value.slice(offset,offset+14000),next:offset+14000<value.length?{...selection,offset:offset+14000}:null}
 return {path,value:value??null,next:null}
}
