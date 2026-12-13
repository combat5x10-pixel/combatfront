import type {AcademyJob,AcademyState,CommanderId,Verification} from '../game/academy/domain'
import type {TrainingDifficulty} from '../core/training'

/** Use the rows belonging to this saved proof, not the newest unrelated
 * candidate or the full profile's later inherited verification. */
export function academyVerificationRows(state:AcademyState,commander:CommanderId,verification:Verification,lessonId?:string,difficulty?:TrainingDifficulty){
 const key=JSON.stringify(verification)
 return state.jobs.slice().reverse().find(job=>job.commander===commander&&(!lessonId||job.lessonId===lessonId)&&(!difficulty||job.difficulty===difficulty)&&job.checkpoint?.result&&JSON.stringify(job.checkpoint.result)===key)?.checkpoint?.rows
}

export function archivedLessonVerification(state:AcademyState,commander:CommanderId,lessonId:string,difficulty:TrainingDifficulty){
 const job=state.jobs.slice().reverse().find(j=>j.commander===commander&&j.lessonId===lessonId&&j.difficulty===difficulty&&j.checkpoint?.result)
 return job?.checkpoint?.result??state.commanders[commander]?.versions[difficulty]?.find(v=>v.lessonIds.includes(lessonId))?.verification
}

export function academyJobProgress(job:AcademyJob){
 const cp=job.checkpoint,primary=cp?.rows.length??0
 if(!cp||cp.revision!==4)return {completed:primary,total:20,label:primary?'Сравниваем прежний и пробный приём':'Ожидает своей очереди',detail:'Одинаковые исходные условия для прежнего и пробного поведения. До конца проверки вывод не делается.'}
 const regression=Object.values(cp.regressionRows??{}).reduce((sum,rows)=>sum+(rows?.length??0),0),prior=(cp.priorKinds?.length??0)*4,full=cp.fullBattleRows?.length??0
 const label=primary<20?'Проверка нового приёма':regression<prior?'Проверка ранее принятых навыков':full<2?'Полные контрольные бои':'Подводим результат проверки'
 return {completed:primary+regression+full,total:20+prior+2,label,detail:`Новый приём: ${primary} / 20 пар; прежние навыки: ${regression} / ${prior}; полные бои: ${full} / 2. Полные бои завершаются по потере артиллерии; длительность сама по себе не даёт победу.`}
}

export {academyHasForegroundWork} from '../game/academy/work-readiness'
