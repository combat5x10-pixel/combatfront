export type ExecutionReason='no_qualifying_match'|'outside_scope'|'version_not_used'|'incomplete_record'|'no_opportunity'|'execution_observed'|'recurrence_observed'
export interface ExecutionCheck {reasonCode:ExecutionReason;reason:string;matchId?:string;at?:number;mode?:string;mapId?:string}
export const executionReasons:Record<ExecutionReason,string>={
 no_qualifying_match:'После назначения ещё нет проверенной записи подходящего боя.',
 outside_scope:'Последний проверенный бой не соответствует режиму или карте этого изменения.',
 version_not_used:'В проверенном бою исполнялась другая версия. Назначенное изменение ещё не наблюдалось.',
 incomplete_record:'Запись не содержит полной и согласованной информации об исполнении. Успех не установлен.',
 no_opportunity:'Версия присутствовала в бою, но нужное условие или проверяемый эпизод не зафиксированы.',
 execution_observed:'Исполнение версии подтверждено сохранённым действием. Это отдельно от доказательства улучшения.',
 recurrence_observed:'В подходящем эпизоде трудность повторилась; требуется повторный разбор.',
}
/** Diagnostic receipts do not grant success or close a service duty. */
export function tacticalExecutionCheck(task:{sourceMode?:string|null;appliedVersionId?:string|null;commanderId:string;engineVersion:string;proposedChange:unknown},report:any,matchId:string,at:number,mode?:string):ExecutionCheck{
 const p=task.proposedChange as {planId?:string;version?:number;mapId?:string}|null,actualMode=mode??report.battleMode,mapId=report.mapId??report.battle?.mapId,trace=report.tacticalExecution?.[task.commanderId]
 let reasonCode:ExecutionReason='incomplete_record'
 if(task.sourceMode&&task.sourceMode!==actualMode||p?.mapId&&p.mapId!=='any'&&typeof mapId==='string'&&p.mapId!==mapId)reasonCode='outside_scope'
 else if(trace&&(trace.planId!==task.appliedVersionId||trace.version!==p?.version)||report.rulesVersion!==undefined&&report.rulesVersion!==task.engineVersion)reasonCode='version_not_used'
 else if(p&&p.planId===task.appliedVersionId&&Number.isSafeInteger(p?.version)&&trace&&Array.isArray(trace.events)&&trace.events.length<=600&&trace.events.every((e:any)=>e&&e.planId===task.appliedVersionId&&e.version===p.version&&e.commander===task.commanderId)){
  const ordered=trace.events.some((e:any)=>e.status==='ordered'&&typeof e.branch==='string'&&e.branch.length>0&&Number.isFinite(e.seconds)&&e.seconds>=0&&e.action&&typeof e.action==='object'&&!Array.isArray(e.action)&&typeof e.action.type==='string'&&e.action.type.length>0)
  reasonCode=ordered?'execution_observed':trace.dropped>0?'incomplete_record':'no_opportunity'
 }
 return {reasonCode,reason:executionReasons[reasonCode],matchId,at,...(actualMode?{mode:actualMode}:{}),...(typeof mapId==='string'?{mapId}:{})}
}
