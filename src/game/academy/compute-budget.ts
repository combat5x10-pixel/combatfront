import type {AcademyState} from './domain'

/** Teaching owns its allowance. Championship pacing never spends these credits. */
export const DEFAULT_TEACHING_LIMIT=320
export const INTENSIVE_TEACHING_LIMIT=2048
export const teachingDailyLimit=(state:AcademyState)=>state.trainingPlan?.revision===1?INTENSIVE_TEACHING_LIMIT:DEFAULT_TEACHING_LIMIT
export function teachingAllowance(state:AcademyState,now:number):number{
 const day=Math.floor(now/86400000),used=state.computeBudget?.day===day?state.computeBudget.used:0
 return Math.max(0,teachingDailyLimit(state)-used)
}
