import {reviewChampionshipOpening,type OpeningReview} from './scout-observation'
import type {AcademyState} from '../src/game/academy/domain'
import {hydrateTournamentEvidence} from './academy-tournament-history'
import {recordInstitutionMessage} from '../src/game/academy/communication'
import {emptyWatch,finishStory,scanStoryPage,type MatchSource,type WatchProgress} from './championship-story'

const kind='championship-story'
type Story=ReturnType<typeof finishStory>
export interface DigestClip {battleId:string;title:string;seconds:number}
interface DeliveryState {through:number;visit:string;format?:2;legacyThrough?:number}
type DigestAccount=AcademyState&{championshipDigest?:DeliveryState}
const available=async(db:any)=>!!(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='championship_watch'").first())?.name
function source(season:string,b:any):MatchSource|undefined{
 if(!b?.fixture||!b.endReason||!Number.isFinite(b.seconds)||!['blue','red','draw'].includes(b.winner))return
 const v=b.visual,openingPolicies:MatchSource['openingPolicies']={}
 for(const side of ['blue','red'] as const){
  const memory=b.tacticalExecution?.[b.fixture[side]]
  if(memory?.side===side&&typeof memory.planId==='string'&&Number.isInteger(memory.version))openingPolicies[side]={side,planId:memory.planId,version:memory.version,dropped:memory.dropped,events:(memory.events??[]).filter((e:any)=>e.seconds<=18&&['ordered','reached'].includes(e.status)).slice(0,8)}
 }
 return {id:season+':'+b.fixture.index,...(Object.keys(openingPolicies).length?{openingPolicies}:{}),season,index:b.fixture.index,blue:b.fixture.blue,red:b.fixture.red,
  finishedAt:b.completedAt??0,seconds:b.seconds,winner:b.winner,reason:b.endReason,
  trace:v?.ref?{...v,frames:[],orders:[]}:undefined,ref:v?.ref,chunks:v?.chunks??0,expectedFrames:v?.frameCount,expectedOrders:v?.orderCount,complete:v?.complete,
  sample:v?.sampleSeconds,mapId:v?.mapId,seed:v?.seed}
}
async function register(db:any,uid:string,sources:MatchSource[]){
 for(let at=0;at<sources.length;at+=60){
  const rows=sources.slice(at,at+60)
  await db.prepare("INSERT OR IGNORE INTO championship_watch(uid,id,finished_at,state,source,progress) SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.finishedAt'),'pending',value,? FROM json_each(?)")
   .bind(uid,JSON.stringify(emptyWatch()),JSON.stringify(rows)).run()
 }
}
async function readSlice(db:any,uid:string,s:MatchSource,w:WatchProgress,openingOrders?:any[]){
 if(w.cursor>=s.chunks)return
 if(!s.ref)throw Error('У записи отсутствует ссылка на блоки')
 const length=Math.min(12,s.chunks-w.cursor),ids=Array.from({length},(_,i)=>s.ref+':'+(w.cursor+i))
 const rows=(await db.prepare("SELECT id,payload FROM academy_history WHERE uid=? AND kind='visual' AND id IN (SELECT value FROM json_each(?))").bind(uid,JSON.stringify(ids)).all()).results??[]
 const pages=new Map<string,string>(rows.map((r:any)=>[r.id,r.payload]))
 for(const id of ids){
  const raw=pages.get(id)
  if(!raw)throw Error('Ожидается сохранённый блок повтора')
  const b=JSON.parse(raw)
  if(b.index!==w.cursor||b.seed!==s.seed||b.mapId!==s.mapId||!Array.isArray(b.frames)||!Array.isArray(b.orders))throw Error('Блок не соответствует матчу')
  if(openingOrders)for(const order of b.orders)if(order.seconds<=18&&openingOrders.length<360)openingOrders.push(order)
  scanStoryPage(w,b,s)
 }
}
function nextOpeningAttempt(review:OpeningReview,previous:OpeningReview|undefined,now:number):OpeningReview{
 if(review.status!=='deferred')return review
 const attempts=(previous?.attempts??0)+1
 return {...review,attempts,retryAt:now+Math.min(21600000,60000*2**Math.min(attempts-1,9))}
}
function deferredOpening(previous:OpeningReview|undefined,error:unknown):OpeningReview{
 return {status:'deferred',receipts:previous?.receipts,reason:String((error as Error).message).slice(0,160)}
}
// Old saves can describe the entire review as finished even when a commander's
// receipt is deferred. Re-read only the original opening slice, independently
// of the story cursor (including stories that have already reached the lobby).
async function retryOpening(db:any,uid:string,now:number){
 const row=await db.prepare(`SELECT id,revision,source,json_extract(progress,'$.openingReview') AS previous
  FROM championship_watch WHERE uid=? AND json_type(progress,'$.openingReview')='object'
  AND (json_extract(progress,'$.openingReview.status')='deferred'
    OR EXISTS (SELECT 1 FROM json_each(progress,'$.openingReview.receipts') WHERE json_extract(value,'$.status') IN ('deferred','schema_unavailable')))
  AND COALESCE(json_extract(progress,'$.openingReview.retryAt'),0)<=?
  ORDER BY COALESCE(json_extract(progress,'$.openingReview.retryAt'),0),finished_at,id LIMIT 1`).bind(uid,now).first()
 if(!row)return
 const previous:OpeningReview=JSON.parse(row.previous)
 let review:OpeningReview
 try{
  const s:MatchSource=JSON.parse(row.source),w=emptyWatch(),orders:any[]=[]
  await readSlice(db,uid,s,w,orders)
  review=await reviewChampionshipOpening(db,uid,s,w,orders,now,previous)
 }catch(error){review=deferredOpening(previous,error)}
 const saved=nextOpeningAttempt(review,previous,now)
 await db.prepare("UPDATE championship_watch SET progress=json_set(progress,'$.openingReview',json(?)),revision=revision+1 WHERE uid=? AND id=? AND revision=?")
  .bind(JSON.stringify(saved),uid,row.id,row.revision).run()
}
async function advance(db:any,uid:string,row:any,now:number,allowReview:boolean){
 const s:MatchSource=JSON.parse(row.source),w:WatchProgress=JSON.parse(row.progress)
 const fromChunk=w.cursor,openingOrders=allowReview&&fromChunk===0&&s.openingPolicies?[]:undefined
 w.pendingMoments=[]
 // A missing or mismatched block never advances the story cursor.
 await readSlice(db,uid,s,w,openingOrders)
 if(openingOrders){
  let review:OpeningReview
  try{review=await reviewChampionshipOpening(db,uid,s,w,openingOrders,now)}catch(error){review=deferredOpening(undefined,error)}
  w.openingReview=nextOpeningAttempt(review,undefined,now)
 }
 const done=w.cursor===s.chunks,status=done?'done':'reading'
 const story=done?finishStory(s,w):undefined
 const moments=w.pendingMoments
 delete w.pendingMoments
 delete w.error
 delete w.readFailures
 const updated=db.prepare('UPDATE championship_watch SET state=?,progress=?,revision=revision+1,retry_at=0 WHERE uid=? AND id=? AND revision=?')
  .bind(status,JSON.stringify(w),uid,row.id,row.revision)
 const writes=[updated]
 const append=(recordKind:string,id:string,body:unknown)=>db.prepare("INSERT OR IGNORE INTO academy_history(uid,kind,id,payload,created_at,archived_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM championship_watch WHERE uid=? AND id=? AND revision=? AND state=? AND json_extract(progress,'$.cursor')=?)")
  .bind(uid,recordKind,id,JSON.stringify(body),s.finishedAt,now,uid,row.id,row.revision+1,status,w.cursor)
 for(let i=0;i<moments.length;i+=40){
  writes.push(append('championship-episodes',row.id+':'+fromChunk+':'+i,{battleId:row.id,fromChunk,moments:moments.slice(i,i+40)}))
 }
 if(story)writes.push(append(kind,row.id,story))
 await db.batch(writes)
}
export async function watchChampionship(db:any,uid:string,state:AcademyState,now:number){
 if(!state.background||state.institutionPolicies?.academy?.enabled===false||!await available(db))return
 const live=(state.tournaments??[]).flatMap(season=>season.results.filter(b=>!!source(season.id,b)).map(bout=>({season,bout,id:season.id+':'+bout.fixture.index})))
 const knownLive=(await db.prepare('SELECT id FROM championship_watch WHERE uid=? AND id IN (SELECT value FROM json_each(?))').bind(uid,JSON.stringify(live.map(row=>row.id))).all()).results??[]
 const registeredLive=new Set(knownLive.map((row:any)=>row.id)),pageLive=live.filter(row=>!registeredLive.has(row.id)).slice(0,8)
 const addressed={tournaments:pageLive.map(({season,bout})=>({...season,results:[bout]}))}
 await hydrateTournamentEvidence(db,uid,addressed)
 await register(db,uid,addressed.tournaments.flatMap(season=>season.results.map((b:any)=>source(season.id,b)).filter((s:any):s is MatchSource=>!!s)))
 // Also discover seasons archived before the tactical review queue existed.
 // Import a bounded page and mark a snapshot only after every eligible bout
 // has been registered. Immutable source records keep their original identity.
 const archive=await db.prepare("SELECT h.id,h.payload FROM academy_history h LEFT JOIN academy_history marker ON marker.uid=h.uid AND marker.kind='championship-indexed-season' AND marker.id=h.id LEFT JOIN academy_history retry ON retry.uid=h.uid AND retry.kind='championship-index-retry' AND retry.id=h.id WHERE h.uid=? AND (retry.seq IS NULL OR retry.archived_at<=?) AND h.kind='job' AND h.id LIKE 'tournaments:%' AND marker.id IS NULL ORDER BY COALESCE(retry.archived_at,0),h.seq DESC LIMIT 1").bind(uid,now).first()
 if(archive){try{
  const season=JSON.parse(archive.payload),bouts=(season.results??[]).filter((b:any)=>source(season.id,b)!==undefined)
  const ids=bouts.map((b:any)=>season.id+':'+b.fixture.index)
  const known=(await db.prepare('SELECT id FROM championship_watch WHERE uid=? AND id IN (SELECT value FROM json_each(?))').bind(uid,JSON.stringify(ids)).all()).results??[]
  const registered=new Set(known.map((r:any)=>r.id))
  const missing=bouts.filter((b:any)=>!registered.has(season.id+':'+b.fixture.index)),page=missing.slice(0,8)
  if(page.length){
   const hydrated=await hydrateTournamentEvidence(db,uid,{tournaments:[{...season,results:page}]})
   await register(db,uid,hydrated.tournaments![0].results.map((b:any)=>source(season.id,b)).filter((s:any):s is MatchSource=>!!s))
  }
  if(page.length===missing.length)await db.prepare("INSERT OR IGNORE INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,'championship-indexed-season',?,'{}',?,?)").bind(uid,archive.id,now,now).run()
  }catch(error){
   // An unreadable archived season cannot block another match or its reader.
   await db.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,'championship-index-retry',?,?,?,?) ON CONFLICT(uid,kind,id) DO UPDATE SET payload=excluded.payload,archived_at=excluded.archived_at").bind(uid,archive.id,JSON.stringify({reason:String((error as Error).message).slice(0,180)}),now,now+60000).run()
  }
 }
 // Reserve a slot for recent recordings that haven't failed. In the other
 // slot, a failed tape rejoins the queue at its retry time, behind older work.
 const select="SELECT id,revision,source,progress FROM championship_watch WHERE uid=? AND state!='done' AND retry_at<=?"
 const newest=await db.prepare(select+' ORDER BY retry_at,finished_at DESC,id DESC LIMIT 1').bind(uid,now).first()
 const oldest=newest?await db.prepare(select+' AND id!=? ORDER BY MAX(finished_at,retry_at),id LIMIT 1').bind(uid,now,newest.id).first():null
 for(const row of [newest,oldest]){
  if(!row)continue
  try{await advance(db,uid,row,now,state.trainingAuthority!=='respect_orders')}catch(err){
   const progress=JSON.parse(row.progress)
   progress.error=String((err as Error).message).slice(0,160)
   progress.readFailures=Math.min(7,(progress.readFailures??0)+1)
   const delayMinutes=Math.min(60,2**(progress.readFailures-1))
   await db.prepare("UPDATE championship_watch SET progress=?,retry_at=?,revision=revision+1 WHERE uid=? AND id=? AND revision=?").bind(JSON.stringify(progress),now+delayMinutes*60000,uid,row.id,row.revision).run()
  }
 }
 if(state.trainingAuthority!=='respect_orders')await retryOpening(db,uid,now)
}
export async function watchSummary(db:any,uid:string){
 if(!await available(db))return {available:false}
 const counts=(await db.prepare("SELECT state,COUNT(*) AS count,SUM(json_extract(progress,'$.cursor')) AS chunks,SUM(json_extract(progress,'$.frames')) AS frames,SUM(json_extract(progress,'$.orders')) AS orders FROM championship_watch WHERE uid=? GROUP BY state").bind(uid).all()).results??[]
 const latest=await db.prepare('SELECT payload FROM academy_history WHERE uid=? AND kind=? ORDER BY seq DESC LIMIT 1').bind(uid,kind).first()
 const last:Story|undefined=latest?JSON.parse(latest.payload):undefined
 const latestOpening=await db.prepare("SELECT id,json_extract(progress,'$.openingReview') AS receipt FROM championship_watch WHERE uid=? AND json_type(progress,'$.openingReview')='object' ORDER BY finished_at DESC LIMIT 1").bind(uid).first()
 return {available:true,counts,lastOpening:latestOpening?{battleId:latestOpening.id,...JSON.parse(latestOpening.receipt)}:undefined,last:last?{title:last.title,headline:last.headline,coverage:last.coverage}:null}
}
// v143 ranked each interval and advanced past every match in it. Recover the
// three actually featured rows per saved message using that exact ranking,
// including text-only stories with no replay link. Source stories are immutable.
async function pendingDigestStories(db:any,uid:string,state:AcademyState,after:number,legacyThrough:number){
 const select=`SELECT s.seq,s.payload FROM academy_history s
  WHERE s.uid=? AND s.kind='championship-story' AND s.seq>?
  AND CAST(json_extract(s.payload,'$.score') AS REAL)>0`
 const firstFour=' ORDER BY s.seq LIMIT 4'
 if(after>=legacyThrough)return (await db.prepare(select+firstFour).bind(uid,after).all()).results
 const active=state.chats.academy.flatMap(message=>{
  const match=/^championship-digest:(\d+)$/.exec(message.id)
  return match?[{end:Number(match[1]),shown:message.delivery?.kind!=='internal'?1:0}]:[]
 })
 const sql=`WITH messages(finish,shown) AS (
   SELECT CAST(substr(id,length('championship-digest:')+1) AS INTEGER),
          COALESCE(json_extract(payload,'$.delivery.kind'),'event')!='internal'
   FROM academy_history WHERE uid=? AND kind='chat:academy' AND id GLOB 'championship-digest:[0-9]*'
   UNION SELECT json_extract(value,'$.end'),json_extract(value,'$.shown') FROM json_each(?)
  ), intervals AS (
   SELECT LAG(finish,1,0) OVER(ORDER BY finish) AS start,finish,MAX(shown) AS shown
   FROM messages WHERE finish<=? GROUP BY finish
  ), by_kind AS (
   SELECT h.seq,h.created_at,i.finish,CAST(json_extract(h.payload,'$.score') AS REAL) AS score,
    ROW_NUMBER() OVER(PARTITION BY i.finish,json_extract(h.payload,'$.kind')
     ORDER BY CAST(json_extract(h.payload,'$.score') AS REAL) DESC,h.created_at DESC,h.seq DESC) AS position
   FROM intervals i JOIN academy_history h ON h.uid=? AND h.kind='championship-story' AND h.seq>i.start AND h.seq<=i.finish
   WHERE i.finish>? AND i.shown=1
  ), featured AS (
   SELECT seq,ROW_NUMBER() OVER(PARTITION BY finish ORDER BY (score>0) DESC,position,score DESC,created_at DESC,seq DESC) AS place FROM by_kind
  ) `+select+' AND s.seq NOT IN (SELECT seq FROM featured WHERE place<=3)'+firstFour
 return (await db.prepare(sql).bind(uid,JSON.stringify(active),legacyThrough,uid,after,uid,after).all()).results
}

async function readDigestPage(db:any,uid:string,state:DigestAccount){
 const previous=state.championshipDigest
 const after=previous?.format===2?previous.through:0
 const legacyThrough=previous?.format===2?(previous.legacyThrough??0):(previous?.through??0)
 const rows=await pendingDigestStories(db,uid,state,after,legacyThrough)
 const page=rows.slice(0,3)
 const stories:Story[]=page.map((row:any)=>JSON.parse(row.payload)).sort((a:Story,b:Story)=>b.score-a.score)
 const hasMore=rows.length>3,last=page.at(-1)?.seq??after
 return {stories,through:hasMore?last:Math.max(last,legacyThrough),hasMore,legacyThrough}
}

// Owner diagnostics use the same page as the lobby, without creating a visit.
export async function previewReturnDigest(db:any,uid:string,state:DigestAccount){
 const {stories,hasMore}=await readDigestPage(db,uid,state)
 return {muted:state.institutionPolicies?.academy?.notifications==='off',hasMore,
  stories:stories.map(s=>({title:s.title,headline:s.headline,seconds:s.at,hasReplay:!!s.ref&&s.coverage.frames>0}))}
}

/** The account CAS commits the message and cursor together. The cursor follows
 * only the oldest three pending stories so busy days cannot hide later ones. */
export async function appendReturnDigest(db:any,uid:string,state:DigestAccount,visit:string|null,now:number){
 const previous=state.championshipDigest
 if(!visit||!/^[a-zA-Z0-9-]{8,80}$/.test(visit)||previous?.visit===visit||state.institutionPolicies?.academy?.notifications==='off')return false
 const key='championship-digest-v2:'+visit
 // A delayed retry from another device may arrive after a newer visit.
 if(state.chats.academy.some(m=>m.id===key)||state.communication?.seen[key]!==undefined||
    await db.prepare("SELECT id FROM academy_history WHERE uid=? AND kind='chat:academy' AND id=?").bind(uid,key).first())return false
 // An older request retrying a version conflict must not create a muted event.
 if((state.communication?.lastAt['academy:event']??0)>now)return false
 const {stories,through,legacyThrough,hasMore}=await readDigestPage(db,uid,state)
 if(!stories.length)return false
 const lines=stories.map(s=>s.title+'. '+s.headline+(s.headline===s.outcome||s.kind==='comeback'?'':' '+s.outcome)+(s.coverage.complete?'':s.coverage.frames?' Сохранилась часть хода боя.':' Доступен итоговый протокол.'))
 const ref=(s:Story):DigestClip=>({battleId:s.id,title:s.title,seconds:s.at})
 const added=recordInstitutionMessage(state,'academy',{id:key,at:now,role:'assistant',presentation:'generated',delivery:{kind:'event',key},
  text:'Дайджест чемпионата.\n\n'+lines.join('\n\n')+(hasMore?'\n\nК следующему входу уже есть ещё истории.':''),
  card:{title:'Дайджест чемпионата',action:'academy',section:'trials',actionLabel:'Открыть чемпионат',
   digestStories:stories.map(ref),digestClips:stories.filter(s=>s.ref&&s.coverage.frames>0).map(ref)}})
 if(added)state.championshipDigest={format:2,visit,through,...(through<legacyThrough?{legacyThrough}:{})}
 return added
}

export async function readDigestReplay(db:any,uid:string,id:string){
 const row=await db.prepare("SELECT source FROM championship_watch WHERE uid=? AND id=? AND state='done'").bind(uid,id).first()
 const s:MatchSource|undefined=row?JSON.parse(row.source):undefined
 if(!s?.trace?.ref)throw Object.assign(Error('Запись матча недоступна'),{status:404})
 const item=await db.prepare('SELECT payload FROM academy_history WHERE uid=? AND kind=? AND id=?').bind(uid,kind,id).first()
 if(!item)throw Object.assign(Error('Разбор матча ещё не завершён'),{status:404})
 const story:Story=JSON.parse(item.payload)
 return {label:story.title,summary:story.headline,trace:s.trace,startSeconds:story.at}
}
