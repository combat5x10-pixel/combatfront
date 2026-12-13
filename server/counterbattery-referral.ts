import type {AcademyState} from '../src/game/academy/domain'
import {ACADEMY_RULES,tuningFingerprint} from '../src/game/academy/domain'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import {PREVIOUS_SCALAR_ADMISSION_RULES} from '../src/game/academy/tournament-compatibility'
import {hydrateTournamentEvidence} from './academy-tournament-history'
import {readTacticalPlans} from './tactics'
import {currentTuning,submitTacticalCandidate} from './tactical-candidates'
import experiment from '../verification/counterbattery/frozen.json'
import record from '../verification/counterbattery/result.json'
import certificate from '../verification/counterbattery/certificate.json'

const commander='friendly:7',mapId='flat-v1',seed=1592486456,index=84
const kind='lab-referral',requestId='counterbattery-'+certificate.digest.slice(0,40)

// The reference is only a reason to prioritize a fresh experiment. It is not
// a saved production checkpoint, an assignment, or a player's match result.
// policy:12 changed admission, not combat: plans without conditional values
// play bit-identically, so a policy:11 reference still justifies the recheck.
const validReference=record.status==='applied'&&[ACADEMY_RULES,PREVIOUS_SCALAR_ADMISSION_RULES].includes(record.engine)&&record.pairs.length===8
 &&record.checks.length===68&&record.checks.every(check=>check.passed)&&record.improvedHoldout===certificate.improvedPairs&&record.improvedHoldout>=2
 &&record.followup.newOrder?.condition==='observed_shell'&&record.baselineFingerprint===experiment.baselineFingerprint
 &&record.fixtureHash===tacticalContentHash(experiment.fixtures)
 &&tacticalContentHash([experiment.base,experiment.candidate.branches,experiment.candidate.settings,record.engine])===certificate.comparisonHash
 &&tacticalContentHash(record)===certificate.digest
type Source={matchId:string;replayRef:string;evidenceIds:string[];attribution:string}
type Receipt={status:'reading'|'waiting'|'submitted';cursor:number;reason?:string;source?:Source}
async function saveReceipt(db:any,uid:string,receipt:Receipt,now:number){
 await db.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,?,?,?,?,?) ON CONFLICT(uid,kind,id) DO UPDATE SET payload=excluded.payload,archived_at=excluded.archived_at WHERE json_extract(academy_history.payload,'$.status')!='submitted' AND json_extract(excluded.payload,'$.cursor')>=json_extract(academy_history.payload,'$.cursor')")
 .bind(uid,kind,requestId,JSON.stringify(receipt),now,now).run()
}
async function sourceBout(db:any,uid:string,state:AcademyState){
 const matches=(bout:any)=>bout?.fixture?.index===index&&bout.fixture.seed===seed&&bout.fixture.mapId===mapId&&bout.fixture.red===commander&&bout.fixture.blue==='enemy:6'
 for(const season of state.tournaments??[]){
  const bout=season.results.find(matches)
  if(bout)return {bout,matchId:season.id+':'+index}
 }
 // Some old season IDs use an earlier spelling. Resolve by frozen fixture,
 // not by constructing a legacy identifier without inspecting its contents.
 const row=await db.prepare("SELECT json_extract(h.payload,'$.id') AS season,b.value AS bout FROM academy_history h JOIN json_each(h.payload,'$.results') b WHERE h.uid=? AND h.kind='job' AND h.id LIKE 'tournaments:%' AND json_extract(b.value,'$.fixture.seed')=? AND json_extract(b.value,'$.fixture.index')=? ORDER BY h.seq DESC LIMIT 1").bind(uid,seed,index).first()
 if(row){
  const b=JSON.parse(row.bout)
  if(!matches(b))return
  const hydrated=await hydrateTournamentEvidence(db,uid,{tournaments:[{id:row.season,results:[b]} as any]})
  return {bout:hydrated.tournaments![0].results[0],matchId:row.season+':'+index}
 }
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_reviews'").first()
 if(!exists)return
 const saved=await db.prepare("SELECT id,json_extract(payload,'$.evidence') AS evidence FROM tactical_reviews WHERE uid=? AND mode='battalion' AND json_extract(payload,'$.evidence.source')='championship' AND json_extract(payload,'$.evidence.result.fixture.seed')=? AND json_extract(payload,'$.evidence.result.fixture.index')=? LIMIT 1").bind(uid,seed,index).first()
 if(!saved)return
 const e=JSON.parse(saved.evidence)
 if(matches(e.result))return {bout:{...e.result,visual:e.visual,tacticalExecution:e.traces},matchId:saved.id}
 return undefined
}

/** Called only for the configured owner in the already-authorized scheduled
 * allowance. Read an authentic archived shot before submitting a hypothesis.
 * A competing candidate can finish first; the account keeps the referral. */
export async function ensureCounterbatteryReferral(db:any,uid:string,state:AcademyState,now:number){
 if(!state.background||state.trainingAuthority==='respect_orders'||state.institutionPolicies?.academy?.enabled===false)return
 const saved=await db.prepare('SELECT payload FROM academy_history WHERE uid=? AND kind=? AND id=?').bind(uid,kind,requestId).first()
 const receipt:Receipt=saved?JSON.parse(saved.payload):{status:'reading',cursor:0}
 if(receipt.status==='submitted')return
 const note=async(status:Receipt['status'],reason?:string)=>{
  receipt.status=status
  if(reason)receipt.reason=reason;else delete receipt.reason
  if(JSON.stringify(receipt)!==saved?.payload)await saveReceipt(db,uid,receipt,now)
 }
 if(!validReference)return note('waiting','Протокол независимой проверки не соответствует текущим правилам.')
 const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tactical_candidates'").first()
 if(!exists)return note('waiting','Хранилище проверок ещё не готово.')
 const plans=await readTacticalPlans(db,uid),ownPlans=plans.filter(p=>p.commander===commander&&p.mode==='battalion')
 const general=ownPlans.find(p=>p.mapId==='any')
 if(!general)return note('waiting','Исходная общая схема Вектора недоступна.')
 if(ownPlans.some(p=>p.mapId===mapId))return note('waiting','Для «Равнины» уже назначена отдельная тактика.')
 const base={...general,mapId,version:1,basedOn:general.id}
 if(tacticalContentHash(base)!==tacticalContentHash(experiment.base))return note('waiting','Общая схема Вектора отличается от проверенной исходной схемы.')
 if(!receipt.source){
  const original=await sourceBout(db,uid,state)
  if(!original)return note('waiting','Исходный матч №85 пока не найден в архиве этого игрока.')
  const {bout,matchId}=original,f=bout?.fixture,v=bout?.visual,trace=bout?.tacticalExecution?.[commander]
  if(!f||f.mapId!==mapId||f.red!==commander||f.blue!=='enemy:6'||!bout.endReason||!v?.ref||!v.complete||!Number.isSafeInteger(v.chunks)||v.chunks<1)return note('waiting','У исходного матча №85 пока нет полного сохранённого повтора.')
  if(trace?.planId!==general.id||trace.version!==general.version)return note('waiting','В исходном матче не подтверждена нужная версия общей схемы Вектора.')
  if(receipt.cursor>=v.chunks)return note('waiting','Полный повтор прочитан. Подходящий приказ артиллерии в нём не найден.')
  const ids=Array.from({length:Math.min(4,v.chunks-receipt.cursor)},(_,i)=>v.ref+':'+(receipt.cursor+i))
  const rows=(await db.prepare("SELECT id,payload FROM academy_history WHERE uid=? AND kind='visual' AND id IN (SELECT value FROM json_each(?))").bind(uid,JSON.stringify(ids)).all()).results??[]
  const parts=new Map<string,string>(rows.map((r:any)=>[r.id,r.payload]))
  for(const id of ids){
   const raw=parts.get(id)
   if(!raw)return note('waiting','Ожидается часть '+(receipt.cursor+1)+' архива повтора №85.')
   const block=JSON.parse(raw)
   if(block.index!==receipt.cursor||block.mapId!==mapId||block.seed!==v.seed)return note('waiting','У части '+(receipt.cursor+1)+' не совпали исходные данные повтора №85.')
   const shot=block.orders?.find((o:any)=>o.side==='blue'&&o.type==='artillery'&&Number.isFinite(o.seconds)&&Array.isArray(o.to)&&o.to.length===2)
   receipt.cursor++
   if(shot){
    receipt.source={matchId,replayRef:v.ref,evidenceIds:['order:'+matchId+':blue:'+shot.seconds+':artillery:'+shot.to.join(','),'visual:'+id],
     attribution:'В архиве матча №85 зафиксирован выстрел соперника на '+shot.seconds+' с. Видимость траектории для Вектора и полезность ответа проверяются отдельно в контрольных боях.'}
    break
   }
  }
  if(!receipt.source)return note('reading','Проверяются следующие части архива повтора №85.')
  await note('waiting','Эпизод найден. Сверяется исходный профиль Вектора.')
 }
 const tuning=await currentTuning(db,uid,commander)
 if(tuningFingerprint(tuning)!==experiment.baselineFingerprint)return note('waiting','Числовой профиль Вектора отличается от профиля независимой проверки.')
 const proposed=structuredClone(experiment.candidate)
 const comparisonHash=tacticalContentHash([base,proposed.branches,proposed.settings,ACADEMY_RULES])
 const reviewed={...receipt.source,labProof:{digest:certificate.digest,pairs:8 as const,improvedPairs:record.improvedHoldout,baselineFingerprint:experiment.baselineFingerprint,comparisonHash}}
 let response
 try{response=await submitTacticalCandidate(db,uid,{requestId,commander,mode:'battalion',expected:1,inheritedBase:{id:general.id,version:general.version},plan:proposed,reportId:receipt.source.matchId},now,reviewed)}catch(error){
  if((error as any)?.status!==409)throw error
  return note('waiting','Постановка отложена: '+(error as Error).message)
 }
 if(response.status==='already_testing')return note('waiting','Ожидается завершение другой приоритетной проверки Вектора.')
 if(response.status==='schema_unavailable')return note('waiting','Хранилище проверок ещё не готово.')
 await note('submitted')
 return response
}
