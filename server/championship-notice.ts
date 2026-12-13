import type {AcademyState} from '../src/game/academy/domain'
import {commanderName} from '../src/game/academy/domain'
import {championshipActivity} from '../src/game/academy/championship'
import {recordInstitutionMessage} from '../src/game/academy/communication'
import {playerMatchNoticeKey} from '../shared/inbox-policy.mjs'

/** Persist a fresh invitation once after the inbox reset. Never advance a match. */
export async function appendWaitingMatchNotices(db:any,uid:string,state:AcademyState,now:number):Promise<boolean>{
 if(state.institutionPolicies?.academy?.notifications==='off')return false
 let changed=false
 for(const season of state.tournaments??[]){
  const activity=championshipActivity(season,now)
  if(activity.phase!=='player'||!activity.next)continue
  const key=playerMatchNoticeKey(season.id,season.completed)
  if(state.communication?.seen[key]!==undefined||state.chats.academy.some(m=>m.id===key))continue
  if(await db.prepare("SELECT id FROM academy_history WHERE uid=? AND kind='chat:academy' AND id=?").bind(uid,key).first())continue
  const opponent=activity.next.blue==='player'?activity.next.red:activity.next.blue
  changed=recordInstitutionMessage(state,'academy',{id:key,at:now,role:'assistant',presentation:'generated',delivery:{kind:'event',key},text:`Ваш следующий соперник — ${commanderName(opponent)}. Чемпионат ждёт вашего матча; сыграйте, когда будете готовы.`,card:{title:'Ваш матч чемпионата',action:'academy',actionLabel:'Перейти к матчу',section:'trials'}})||changed
 }
 return changed
}
