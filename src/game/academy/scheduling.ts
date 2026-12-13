import {ACADEMY_RULES,type AcademyJob,type AcademyState,type CommanderId} from './domain'
import {curriculumSkill} from './curriculum'
import {hasVerificationVerdict} from './verification-evidence'

// Curriculum source identifiers are historical provenance, not the rules of
// the new trial. These are the published curricula since that queue existed.
const CURRICULUM_SOURCES=new Set([
 `curriculum:${ACADEMY_RULES}`,
 'curriculum:rules:12:terrain:2:logistics:1:artillery:1:academy:11:policy:11',
 'curriculum:rules:12:terrain:2:logistics:1:artillery:1:academy:11:policy:10',
 'curriculum:rules:12:terrain:2:logistics:1:artillery:1:academy:10:policy:9',
 'curriculum:rules:12:terrain:2:logistics:1:artillery:1:academy:6:policy:5',
 'curriculum:rules:12:terrain:2:logistics:1:artillery:1:academy:7:policy:6',
])

/** A turn normally lasts until a frozen proof reaches its verdict. Very long
 * full battles yield after this many persisted CPU claims, retaining their
 * exact checkpoint so the remaining commanders still get a turn. */
export const MAX_TRAINING_FOCUS_SLICES=64
/** After four roster rotations an old ready job cannot lose to fresh referrals. */
export const MAX_JOB_WAIT_TURNS=72

export interface AcademyScheduling {
 sequence:number
 lastServed:Partial<Record<CommanderId,number>>
 readySince?:Record<string,number>
 focus?:{jobId:string;slices:number}
}

function available(job:AcademyJob,now:number):boolean{
 return job.state==='pending'||job.state==='running'&&job.leaseUntil<now
}

/** Paid work and settling existing evidence need no new daily reservation. */
export function canResumeTraining(job:AcademyJob|undefined):boolean{
 const cp=job?.checkpoint
 return !!cp&&(!!cp.active||cp.workCredits>0||hasVerificationVerdict(cp))
}

/** Rotate commanders between proofs, not between their two-pair CPU slices.
 * Otherwise the first day's teaching allowance is spread over eighteen
 * unfinished proofs and produces no verdict for any of them. */
export function nextTrainingJob(state:AcademyState,now:number,canStart=true):AcademyJob|undefined{
 const jobs=state.jobs.filter(job=>available(job,now)&&(canStart||canResumeTraining(job))),focus=state.scheduling?.focus
 if(focus&&Number.isInteger(focus.slices)&&focus.slices>0&&focus.slices<MAX_TRAINING_FOCUS_SLICES){
  const current=jobs.find(job=>job.id===focus.jobId)
  if(current)return current
 }
 const priority=(job:AcademyJob)=>{
  const since=state.scheduling?.readySince?.[job.id]
  if(since!==undefined&&(state.scheduling?.sequence??0)-since>=MAX_JOB_WAIT_TURNS)return -1
  const lesson=state.lessons.find(l=>l.id===job.lessonId),cp=job.checkpoint
  if(cp&&(cp.rows.length||cp.active||cp.pendingBefore||cp.completedScenarios))return 0
  if(lesson?.serviceTask)return 1
  if(job.requestedByPlayer||lesson?.source.type==='chat')return 2
  // Revalidated executable curriculum must get a turn after inherited partial
  // proofs. Otherwise a growing feed of automatic legacy battle referrals
  // repeatedly inserts higher-priority work ahead of every new skill. A
  // migration preserves lesson provenance while starting a current trial.
  if(lesson?.source.commander===job.commander&&lesson.source.type==='exercise'&&CURRICULUM_SOURCES.has(lesson.source.id)&&curriculumSkill(lesson.kind)
   &&(!cp||cp.rulesVersion===ACADEMY_RULES&&cp.revision===4&&cp.kind===lesson.kind&&cp.difficulty===job.difficulty))return 3
  if(lesson?.source.commander!==job.commander)return 6
  if(lesson?.source.type==='battle')return 4
  return 5
 }
 const served=(job:AcademyJob)=>state.scheduling?.lastServed[job.commander]??0
 return jobs.sort((a,b)=>served(a)-served(b)||priority(a)-priority(b)||a.at-b.at||a.id.localeCompare(b.id))[0]
}

/** Called in the same durable claim as the engine checkpoint. Repeated claims
 * spend a bounded focus slice without moving the commander to the back again.
 * A verdict/failure removes that job from selection; its next proof then waits
 * behind the other commanders, including when the rejected policy is retried. */
export function markTrainingTurn(state:AcademyState,job:AcademyJob):void{
 const schedule=state.scheduling??={sequence:0,lastServed:{}}
 const ready=new Set(state.jobs.filter(j=>j.state==='pending'||j.state==='running').map(j=>j.id))
 schedule.readySince??={}
 for(const id of Object.keys(schedule.readySince))if(!ready.has(id))delete schedule.readySince[id]
 for(const id of ready)schedule.readySince[id]??=schedule.sequence
 // A received turn resets only this job; other ready tasks keep their age.
 schedule.readySince[job.id]=schedule.sequence
 if(schedule.focus?.jobId===job.id&&Number.isInteger(schedule.focus.slices)&&schedule.focus.slices>0&&schedule.focus.slices<MAX_TRAINING_FOCUS_SLICES){
  schedule.focus.slices++
  return
 }
 schedule.lastServed[job.commander]=++schedule.sequence
 schedule.focus={jobId:job.id,slices:1}
}

type EngineKind=NonNullable<AcademyState['lastBackgroundKind']>
/** A drill and a plan verification share one teaching slot. Keep its own
 * cursor: a second slice spent on the tournament must not erase the turn. */
export function nextAcademyEngine(state:Pick<AcademyState,'lastBackgroundKind'|'lastTeachingKind'>,ready:Record<EngineKind,boolean>,served:ReadonlySet<string>):EngineKind|undefined{
 const groups=['tournament','training','benchmark'] as const
 const last=state.lastBackgroundKind==='tactic'?'training':state.lastBackgroundKind
 const cursor=last?groups.indexOf(last):-1
 for(let offset=1;offset<=groups.length;offset++){
  const group=groups[(cursor+offset)%groups.length]
  if(group!=='training'){
   if(ready[group]&&!served.has(group))return group
   continue
  }
  if(served.has('training')||served.has('tactic'))continue
  const previous=state.lastTeachingKind??state.lastBackgroundKind
  if(ready.tactic&&(!ready.training||previous==='training'))return 'tactic'
  if(ready.training)return 'training'
 }
 return undefined
}
