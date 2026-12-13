/** A controller's audit reply is computed from its own persisted observations.
 * It is neither a simulated human confession nor an LLM's invented memory. The
 * request, exact recipient, returned answers and duty acknowledgement are stored
 * independently of the investigation's conclusions. */
const duties = {
 artillery_loss: 'При повторном повреждении орудия проверить возможность смены позиции; если выход доступен — выполнить отход, затем восстановить огневую поддержку. Если выход закрыт — сохранить причину отказа и запросить прикрытие.',
 repeated_attacks: 'После потери атакующей группы остановить повтор той же атаки, проверить превосходство и огневую поддержку, затем выбрать подкрепление или другое направление.',
 unused_reserve: 'При ухудшении на участке проверить доступный резерв и время подхода; направить помощь при проходимом маршруте либо зафиксировать, что мешает её прибытию.',
 command_response: 'На критический сигнал проверить выполнимые действия в своём районе, принять приказ к исполнению либо сообщить конкретное ограничение; повторно оценить результат действия.',
};
export const correctiveDuty = kind => duties[kind] ?? duties.command_response;
const targetId = value => value?.faction === 'friendly' && Number.isInteger(value.officer) && value.officer >= 0 && value.officer < 9 ? `friendly:${value.officer}` : null;

/** A loss, an accusation or a missing command is not an order audit. Historical
 * records without this explicit execution-time evidence remain unresolved. */
export function normalizeOrderExecution(value,start,end) {
 if(!value||typeof value.orderId!=='string'||!value.orderId||value.orderId.length>160||!/^friendly:[0-8]$/.test(value.commanderId??'')||
  value.source!=='engine_order_audit'||value.issuedBy!=='brigade'||!['artillery_relocate','reinforce','change_task'].includes(value.action)||
  !['available','blocked','unknown'].includes(value.feasibility)||!['executed','not_executed','unknown'].includes(value.execution)||!['complete','partial'].includes(value.coverage)||
  ![value.issuedAt,value.acknowledgedAt,value.deadlineAt,start,end].every(Number.isFinite)||value.issuedAt<start||value.acknowledgedAt<value.issuedAt||value.deadlineAt<value.acknowledgedAt||value.deadlineAt>end||
  !Array.isArray(value.constraints)||value.constraints.length>20||value.constraints.some(s=>typeof s!=='string'||!s.trim()||s.length>300))return null;
 return {source:value.source,issuedBy:value.issuedBy,orderId:value.orderId,commanderId:value.commanderId,issuedAt:value.issuedAt,acknowledgedAt:value.acknowledgedAt,deadlineAt:value.deadlineAt,action:value.action,feasibility:value.feasibility,execution:value.execution,coverage:value.coverage,constraints:[...value.constraints]};
}

export function createCommanderInquiry(serviceCase, now) {
 const commanderId=targetId(serviceCase.commanderAccount?.commanderTarget);
 if(!commanderId||!serviceCase.subject||serviceCase.mode!=='brigade')return null;
 const evidenceIds=serviceCase.evidence.map(e=>e.id);
 return {revision:1,id:`${serviceCase.id}:commander-inquiry:1`,caseId:serviceCase.id,battleId:serviceCase.battleId,
  commanderId,mode:'brigade',difficulty:serviceCase.difficulty??null,requestedAt:now,state:'pending',attempts:0,
  questions:[
   {id:'actions',text:'Какие действия и приказы записаны в вашем районе в проверяемый момент?',evidenceIds},
   {id:'decision',text:serviceCase.subject.question,evidenceIds},
   {id:'constraints',text:'Подтверждает ли запись доступность альтернативы и ограничения её исполнения?',evidenceIds},
   {id:'duty',text:'Какую конкретную задачу исправления вы получили?',evidenceIds},
  ],
  duty:{taskId:`${serviceCase.id}:corrective:${serviceCase.subject.kind}`,commanderId,mode:'brigade',difficulty:serviceCase.difficulty??null,
   instruction:correctiveDuty(serviceCase.subject.kind),status:'issued'}};
}

/** Separate responder boundary: callers may fail or retry delivery, but may not
 * infer a reply just because a request was created. This adapter has no hidden
 * battlefield access and refuses a different commander or altered evidence. */
export async function respondToCommanderInquiry({request,serviceCase,now}) {
 const expected=createCommanderInquiry(serviceCase,request.requestedAt);
 if(!expected||expected.id!==request.id||expected.commanderId!==request.commanderId||expected.battleId!==request.battleId||
   JSON.stringify(expected.questions)!==JSON.stringify(request.questions)||JSON.stringify(expected.duty)!==JSON.stringify({...request.duty,status:'issued'}))throw new Error('Адресат или материалы запроса ВСП изменились.');
 const observations=serviceCase.commanderAccount.observations.filter(row=>serviceCase.evidence.some(e=>e.id===row.evidenceId));
 const refs=observations.map(row=>row.evidenceId);
 const archived=(serviceCase.commanderAccount.statements??[]).slice(-1)[0];
 const traces=serviceCase.evidence.filter(e=>e.controllerDecision&&e.kind==='controller_artillery_decision').slice(-6);
 const orders=serviceCase.evidence.filter(e=>e.kind==='order_execution_audit'&&normalizeOrderExecution(e.orderExecution,e.seconds,e.endSeconds)&&e.orderExecution.commanderId===request.commanderId);
 const traceRefs=[...traces,...orders].map(e=>e.id);
 const decisionText=traces.map(e=>e.description).join('\n');
 const answers=[
  {questionId:'actions',status:'recorded',text:serviceCase.subject.action,evidenceIds:refs},
  {questionId:'decision',status:traces.length||orders.length?'recorded':archived?'statement':'unknown',text:traces.length||orders.length
   ? `Аудит контроллера: сохранённые причины и результаты решений:\n${[decisionText,...orders.map(e=>e.description)].filter(Boolean).join('\n')}`
   : archived
   ? `Архивное пояснение комбата по этому бою: «${String(archived.text).slice(0,900)}». Причины требуют сопоставления с журналом.`
   : 'Причина выбора в момент решения в журнале не сохранена. Аудит не может восстановить незаписанный мотив. Действия перечислены отдельно.',evidenceIds:traceRefs,...(archived?{statementId:archived.id}:{})},
  {questionId:'constraints',status:traces.length?'recorded':'unknown',text:traces.length
   ? traces.map(e=>{const d=e.controllerDecision;return `На ${Math.round(d.seconds)} с: ${d.suppressed?'орудие подавлено':'подавления нет'}, ${d.moving?'перемещение выполняется':'орудие неподвижно'}, развёртывание — ${Math.ceil(d.redeploySeconds)} с.${d.candidateCount!==undefined?` Проверенных направлений: ${d.candidateCount}; попыток команды: ${d.attemptedCount??0}.`:''}`}).join('\n')+' Это состояние в момент решения; успешность другого варианта не доказана.'
   : 'В записи этого эпизода нет полного состояния доступных маршрутов, блокировок и приоритетов на момент каждого решения. Не утверждаю, что отход или подкрепление были возможны.',evidenceIds:traceRefs},
  {questionId:'duty',status:'acknowledged',text:request.duty.instruction,evidenceIds:[]},
 ];
 return {requestId:request.id,commanderId:request.commanderId,battleId:request.battleId,at:now,
  source:'controller_audit',answers,observations,
  acknowledgement:{taskId:request.duty.taskId,commanderId:request.commanderId,mode:request.mode,difficulty:request.difficulty,at:now},
  limitation:'Автоматический аудит исполнительного контроллера по сохранённой записи. Это не личное пояснение и не признание вины. Реальное архивное пояснение, если оно найдено, приведено отдельно. Получение задачи не означает исправление навыка.'};
}

/** Validate even an injected responder: no cross-case answer or invented proof
 * can be attached to another commander. Failure leaves a retryable inquiry. */
export function acceptCommanderReply(request,reply,serviceCase) {
 if(reply?.requestId!==request.id||reply.commanderId!==request.commanderId||reply.battleId!==request.battleId||reply.source!=='controller_audit'||!Number.isFinite(reply.at)||
  reply.acknowledgement?.taskId!==request.duty.taskId||reply.acknowledgement.commanderId!==request.commanderId||
  reply.acknowledgement.mode!==request.mode||reply.acknowledgement.difficulty!==request.difficulty||
  !Array.isArray(reply.answers)||reply.answers.length!==request.questions.length)throw new Error('Ответ комбата не соответствует запросу ВСП.');
 const evidence=new Set(serviceCase.evidence.map(e=>e.id));
 const questionIds=new Set();
 for(const answer of reply.answers){
  if(!request.questions.some(q=>q.id===answer.questionId)||questionIds.has(answer.questionId)||!['recorded','statement','unknown','acknowledged'].includes(answer.status)||
   typeof answer.text!=='string'||!answer.text.trim()||answer.text.length>4000||!Array.isArray(answer.evidenceIds)||answer.evidenceIds.some(id=>!evidence.has(id)))throw new Error('В ответе комбата есть неподтверждённая ссылка.');
  questionIds.add(answer.questionId);
 }
 return {...request,state:'answered',answeredAt:reply.at,error:undefined,retryAfterAt:undefined,leaseToken:undefined,leaseUntil:undefined,
  response:reply,duty:{...request.duty,status:'acknowledged',acknowledgedAt:reply.at},
  review:reply.answers.map(answer=>({questionId:answer.questionId,status:answer.status==='recorded'?'record_supported':answer.status==='acknowledged'?'duty_received':'unresolved',evidenceIds:answer.evidenceIds}))};
}

/** Compare the controller's reply with structured decision-time observations.
 * A successful command, a rules rejection and an unobserved alternative are
 * different findings; none alone establishes fault or a preventable loss. */
export function assessCommanderReply(serviceCase) {
 const refs=new Set((serviceCase.commanderInquiry?.response?.answers??[]).filter(a=>a.status==='recorded').flatMap(a=>a.evidenceIds));
 const traces=serviceCase.evidence.filter(e=>e.kind==='controller_artillery_decision'&&e.controllerDecision&&refs.has(e.id));
 const definitions=[
  ['evacuation_started',['evacuate_exposed'],'Комбат выполнил команду смены позиции: движок принял отход. Потерю нельзя объяснять полным бездействием.'],
  ['evacuation_in_progress',['already_moving'],'В проверенные моменты орудие уже меняло позицию; повторная команда отхода не требовалась.'],
  ['command_unavailable',['suppressed','redeploying'],'В проверенные моменты отход был недоступен из-за подавления или развёртывания орудия. Это подтверждённое ограничение, а не отказ исполнить доступный приказ.'],
  ['observed_route_unavailable',['no_observed_route'],'Среди проверенных направлений контроллер не нашёл выхода, свободного от наблюдаемого противника. Наличие другого безопасного маршрута не установлено.'],
  ['command_rejected',['engine_rejected'],'Комбат пытался переместить орудие; правила боя отклонили проверенные команды. Причину отказа сверх сохранённого состояния установить нельзя.'],
  ['cover_dispatched',['relieve_contact'],'Комбат направил доступную группу прикрытия к орудию. Факт отправки подтверждён; сам по себе он не доказывает своевременное прибытие.'],
  ['cover_unavailable',['no_available_cover'],'Контроллер проверил помощь связанному контактом орудию и не нашёл подходящей доступной группы прикрытия.'],
 ];
 const findings=definitions.flatMap(([kind,reasons,claim])=>{
  const rows=traces.filter(e=>reasons.includes(e.controllerDecision.reason)||kind==='command_unavailable'&&e.controllerDecision.decision!=='move'&&(e.controllerDecision.suppressed||e.controllerDecision.redeploySeconds>0));
  return rows.length?[{kind,claim,evidenceIds:rows.map(e=>e.id)}]:[];
 });
 const target=targetId(serviceCase.commanderAccount?.commanderTarget);
 const orderEvidence=serviceCase.evidence.filter(e=>e.kind==='order_execution_audit');
 const orders=orderEvidence.filter(e=>refs.has(e.id)).map(e=>({e,order:normalizeOrderExecution(e.orderExecution,e.seconds,e.endSeconds)})).filter(row=>row.order?.commanderId===target);
 const complete=orders.filter(({order})=>order.coverage==='complete');
 const breach=complete.filter(({order})=>order.feasibility==='available'&&order.execution==='not_executed'&&!order.constraints.length);
 const complied=complete.filter(({order})=>order.execution==='executed');
 const blocked=complete.filter(({order})=>order.feasibility==='blocked'&&order.constraints.length>0);
 for(const [kind,rows,claim] of [
  ['order_breach',breach,'Запись подтверждает неисполнение принятого приказа: действие было доступно до срока, ограничений не зафиксировано. Установлен конкретный сбой исполнения ИИ; поражение само по себе не определяет вину.'],
  ['order_complied',complied,'Проверяемый принятый приказ исполнен. Версия его неисполнения опровергнута записью.'],
  ['order_blocked',blocked,'Исполнение проверяемого приказа было недоступно по сохранённым ограничениям. Нарушение этого приказа не установлено.'],
 ])if(rows.length)findings.push({kind,claim,evidenceIds:rows.map(({e})=>e.id)});
 const factualConclusion=breach.length?'order_breach_supported':orders.length&&orders.length===orderEvidence.length&&orders.length===complete.length&&orders.every(row=>complied.includes(row)||blocked.includes(row))?'no_violation':'insufficient_evidence';
 const unresolved=traces.length
  ? ['Запись подтверждает перечисленные решения и ограничения в указанные моменты; она не доказывает, что любой другой вариант предотвратил бы потерю.']
  : ['Причины выбора и доступность альтернатив в момент решения не сохранены. Историческую возможность отхода подтвердить нельзя.'];
 return {summary:findings.length?findings.map(f=>f.claim).join(' '):'В этом бою записаны действия, но нет причин решений контроллера. Возможность предотвратить потерю не установлена.',factualConclusion,findings,unresolved};
}
