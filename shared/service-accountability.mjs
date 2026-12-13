const list = value => Array.isArray(value) ? value : [];
// Jobs are appended by the Academy CAS; two candidates may share a timestamp.
// UUID ordering must not resurrect an earlier rejected candidate.
const latest = rows => rows.at(-1);
const commanderId = task => task.commanderTarget?.faction==='friendly'&&Number.isInteger(task.commanderTarget.officer)&&task.commanderTarget.officer>=0&&task.commanderTarget.officer<9 ? `friendly:${task.commanderTarget.officer}` : null;
const fingerprint = version => {
 const baseline=Object.fromEntries(String(version.baseline??'').split('|').map(pair=>{const split=pair.lastIndexOf(':');return [pair.slice(0,split),Number(pair.slice(split+1))];}));
 return Object.keys(baseline).sort().map(key=>`${key}:${version.patch?.[key]??baseline[key]}`).join('|');
};

/** Academy supplies a persisted, current-baseline projection. A trial receipt is
 * not discharge of a duty: the exact applied policy must face the same task in
 * later complete battles. Unknown opportunities and missing telemetry never
 * count as success. This module changes no tuning, ratings or battle outcomes. */
export function evaluateServiceAccountability(task,caseId,academy,{rulesVersion,now=Date.now()}={}) {
 const target=commanderId(task),difficulty=task.trainingDifficulty??'exam',lessonIds=[...new Set(list(task.activeLessonIds??task.lessonIds))];
 const unresolved=(status,reason,revalidationKey)=>({status,resultReason:reason,monitoring:{required:2,observations:[],state:'awaiting_training'},academyReport:undefined,revalidationKey});
 if(!target||!lessonIds.length)return unresolved(task.status==='pending'?'pending':'queued','ВСП передаёт конкретное условие Академии. Подтверждённого адресного отчёта об обучении ещё нет.');
 const lessons=lessonIds.map(id=>list(academy?.lessons).find(l=>l.id===id));
 if(lessons.some(l=>!l||l.serviceTask?.caseId!==caseId||l.serviceTask?.taskId!==task.id||l.source?.commander!==target||l.kind!==task.kind))
  return unresolved('queued','Отчёт Академии не связан с этой обязанностью и этим комбатом. Исполнение не подтверждено.');
 const jobs=lessonIds.map(id=>latest(list(academy?.jobs).filter(j=>j.commander===target&&j.difficulty===difficulty&&j.lessonId===id)));
 if(jobs.some(j=>!j||['pending','running'].includes(j.state)))return unresolved('queued','Академия отрабатывает условие ВСП. До завершения адресных испытаний изменение не считается доказанным.');
 if(!rulesVersion||jobs.some(j=>j.checkpoint?.rulesVersion!==rulesVersion||j.checkpoint?.result?.rulesVersion!==rulesVersion))
  return unresolved('queued','Предыдущий отчёт относится к другим правилам или неполным данным. Академия должна перепроверить условие; прежнее заключение сохранено.',rulesVersion?`rules:${rulesVersion}`:undefined);
 if(jobs.some(j=>j.state!=='done'||j.checkpoint?.result?.accepted!==true))
  return unresolved('rejected','Академия не подтвердила безопасное улучшение на контрольных испытаниях. Условие ВСП остаётся открытым; требуется другой проверяемый вариант.');
 // Only the active version is considered. Never fall back to a stale earlier
 // success when a newer policy is incompatible, revoked or lacks this lesson.
 const version=list(academy?.commanders?.[target]?.versions?.[difficulty]).filter(v=>!v.revokedAt).at(-1);
 if(!version||version.applicable!==true||version.rulesVersion!==rulesVersion||version.verification?.rulesVersion!==rulesVersion||version.verification?.accepted!==true||lessonIds.some(id=>!list(version.lessonIds).includes(id)))
  return unresolved('queued','Отчёт об испытаниях сохранён, но сейчас проверенный навык не применяется к этому комбату. Академия должна восстановить применимость или провести новую проверку. Ответственность не снята.',`policy:${rulesVersion}:${version?.version??0}:${version?.at??0}:${version?.applicable===false?'inapplicable':'missing'}`);
 const policyFingerprint=fingerprint(version);
 const academyReport={issuer:'academy',caseId,taskId:task.id,commander:target,difficulty,lessonIds,jobIds:jobs.map(j=>j.id).sort(),rulesVersion,version:version.version,baselineFingerprint:version.baseline,policyFingerprint,...(version.tacticalFingerprint?{tacticalFingerprint:version.tacticalFingerprint}:{}),acceptedAt:version.at};
 const identity=JSON.stringify(academyReport);
 const previous=task.academyReport&&JSON.stringify(task.academyReport)===identity?list(task.monitoring?.observations):[];
 const observations=new Map(previous.map(o=>[`${o.mode}:${o.reportId}`,o]));
 for(const event of list(academy?.careerEvents)) {
  const p=event.behaviorProvenance,check=list(event.skillChecks).find(c=>c.kind===task.kind&&c.eligible===true&&typeof c.recurrence==='boolean'&&list(c.evidenceIds).length);
  if(event.commander!==target||event.kind!=='battle'||event.mode!==task.obligation?.mode||typeof event.id!=='string'||!event.id||!event.reportId||!['victory','defeat','draw'].includes(event.outcome)||
    !Number.isFinite(event.at)||event.at<=version.at||event.at>now||event.difficulty!==difficulty||!check||!p||p.revision!==1||p.commander!==target||p.projected!==false||p.mixed||
    p.version!==version.version||p.at!==version.at||p.rulesVersion!==rulesVersion||p.difficulty!==difficulty||p.trainedDifficulty!==difficulty||p.baselineFingerprint!==version.baseline||p.policyFingerprint!==policyFingerprint||version.tacticalFingerprint!==undefined&&p.tacticalFingerprint!==version.tacticalFingerprint||lessonIds.some(id=>!list(p.lessonIds).includes(id)))continue;
  const key=`${event.mode}:${event.reportId}`;
  // Two archive representations of one battle are still one opportunity. A
  // confirmed recurrence cannot be erased by a duplicate positive summary.
  if(observations.get(key)?.recurrence&&!check.recurrence)continue;
  observations.set(key,{eventId:event.id,reportId:event.reportId,at:event.at,mode:event.mode,recurrence:check.recurrence,evidenceIds:[...check.evidenceIds],reason:String(check.reason??'').slice(0,1000)});
 }
 const ordered=[...observations.values()].sort((a,b)=>a.at-b.at||a.eventId.localeCompare(b.eventId));
 const recurrence=ordered.find(o=>o.recurrence),successful=ordered.filter(o=>!o.recurrence);
 const retained=ordered.slice(-40);if(recurrence&&!retained.includes(recurrence))retained.splice(0,1,recurrence);
 const monitoring={required:2,observations:retained,state:recurrence?'recurrence':successful.length>=2?'fulfilled':'observing',...(recurrence?{recurrenceEventId:recurrence.eventId}:{})};
 return {academyReport,monitoring,revalidationKey:recurrence?`recurrence:${recurrence.eventId}`:undefined,status:recurrence?'rejected':successful.length>=2?'verified':'monitoring',resultReason:recurrence
  ? 'В последующем бою снова зафиксирован проверяемый сбой поведения. ВСП возобновляет контроль условия и возвращает материалы Академии. Сам исход боя не является доказательством вины.'
  : successful.length>=2
  ? 'Академия подтвердила действующий навык; в двух последующих боях на уровне «Экзамен» под приказами комбрига записаны нужные действия без повторения проверяемой ошибки. Условие выполнено. Последующие подтверждённые повторы возобновят контроль.'
  : `Академия подтвердила изменение, и оно применяется к этому комбату. ВСП проверяет перенос в реальные бои комбрига на уровне «Экзамен»: ${successful.length} из 2 нужных эпизодов. Бой без подходящей ситуации не засчитывается.`};
}
