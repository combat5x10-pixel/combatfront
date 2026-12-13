import {auth} from '../firebase/config'
import type {MatchEndReason,MatchWinner,Side} from '@core/types'

export type BattleVerdictStatus='queued'|'running'|'confirmed'|'disputed'|'failed'|'unverifiable'
export interface BattleVerdictView{code:string;status:BattleVerdictStatus;winner:MatchWinner|null;reason:MatchEndReason|null;tick:number|null;
 claimedWinner:MatchWinner|null;claimedReason:MatchEndReason|null;side:Side;differs:boolean}

async function call<T>(path:string,body?:unknown):Promise<T>{
 const user=auth.currentUser;if(!user)throw Object.assign(Error('Войдите в аккаунт.'),{status:401})
 const token=await user.getIdToken()
 const response=await fetch(path,{method:body===undefined?'GET':'POST',cache:'no-store',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})})
 const data=await response.json().catch(()=>null)
 if(!response.ok||!data)throw Object.assign(Error(data?.error||'Проверка боя временно недоступна.'),{status:response.status})
 return data as T
}
/** Queue the finished room for the server verdict; repeated calls are harmless. */
export const submitBattleVerdict=(code:string)=>call<{status:BattleVerdictStatus}>('/api/battle-verdicts/submit',{code})
export const advanceBattleVerdict=(code?:string)=>call<{status:BattleVerdictStatus;waiting:boolean}>('/api/battle-verdicts/advance',code?{code}:{})
export async function readBattleVerdicts(codes:string[]):Promise<Map<string,BattleVerdictView>>{
 const unique=[...new Set(codes)].filter(code=>/^[A-HJ-KM-NP-Z2-9]{4}$/.test(code)).slice(0,50)
 if(!unique.length)return new Map()
 const data=await call<{verdicts:BattleVerdictView[]}>('/api/battle-verdicts?codes='+unique.join(','))
 return new Map(data.verdicts.map(v=>[v.code,v]))
}
export const verdictPending=(status?:BattleVerdictStatus)=>status==='queued'||status==='running'

/** Short neutral player wording (ТЗ: no words about cheating or violations). */
export function verdictNote(view:BattleVerdictView|undefined):string{
 if(!view||verdictPending(view.status))return 'Предварительный итог. Ожидает подтверждения сервера.'
 if(view.status==='confirmed'&&!view.differs)return 'Итог подтверждён сервером.'
 if(view.status==='unverifiable')return 'Бой сыгран до проверки на сервере и не учитывается в рейтинге.'
 if(view.status==='failed')return 'Проверка боя не завершилась. Бой не учтён в рейтинге.'
 return 'Результат боя не подтвердился и не учтён в рейтинге.'
}
