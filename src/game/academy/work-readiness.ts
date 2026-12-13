import {playerMatchNoticeKey} from '../../../shared/inbox-policy.mjs'
import {INTERNAL_LEARNING_ENABLED} from '../tactics/domain'
import type {AcademyState} from './domain'
import {tournamentDue} from './championship'
import {playerFixture,tournamentFixtures} from './benchmarks'
import {canResumeTraining} from './scheduling'
import {teachingAllowance} from './compute-budget'

export function academyHasForegroundWork(state:AcademyState,now=Date.now()):boolean{
 if(!state.background||state.institutionPolicies?.academy?.enabled===false)return false
 if(!INTERNAL_LEARNING_ENABLED)return !!state.tournaments?.some(t=>tournamentDue(t,now))
 // New accounts start with the enabled default curriculum. Bootstrap it once
 // through the same leased POST; observing an established idle account stays
 // read-only and cannot recreate completed assignments.
 if(state.version===0&&!state.jobs.length&&!state.lessons.length&&!state.cycles)return true
 // Saving child assignments consumes no simulation credit. Even at the daily
 // limit, an interrupted approved request must recover its remaining receipts.
 if(state.pendingChatActions?.some(a=>a.state==='pending')||state.programs?.some(p=>p.children.some(c=>!c.jobId)))return true
 // A status is a past observation, not a day-long lock: a reserved match can
 // become due, the daily allowance can reset, and paid work can still resume.
 const allowance=teachingAllowance(state,now)
 if(state.tournaments?.some(t=>tournamentDue(t,now)))return true
 if(state.institutionPolicies?.academy?.notifications!=='off'&&state.tournaments?.some(t=>{
  if(['archived','done','failed'].includes(t.status)||(t.nextMatchAt??0)>now||!playerFixture(tournamentFixtures(t.seedOffset,t.suiteVersion,t.calendarVersion)[t.completed]))return false
  const key=playerMatchNoticeKey(t.id,t.completed)
  return state.communication?.seen[key]===undefined&&!state.chats.academy.some(m=>(m.id===key||m.id===key+':delivery')&&m.delivery?.kind!=='internal')
 }))return true
 if(state.externalEvaluations?.some(b=>['queued','running'].includes(b.status)&&(!!b.checkpoint||allowance>0)))return true
 if(state.benchmarks?.some(b=>['queued','running'].includes(b.status)&&(!!b.checkpoint||allowance>0)))return true
 return state.jobs.some(job=>(job.state==='pending'||job.state==='running'&&job.leaseUntil<now)&&(allowance>0||canResumeTraining(job)))
}
