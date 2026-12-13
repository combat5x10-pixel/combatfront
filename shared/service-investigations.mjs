import {createCommanderInquiry,correctiveDuty,assessCommanderReply,normalizeOrderExecution} from './commander-inquiry.mjs';
/** Game investigation records. Causal hypotheses are not findings of misconduct.
 * This module deliberately has no transition that convicts or punishes a player. */
export const SERVICE_CASE_REVISION = 2;
export const SERVICE_CASE_STATUS_LABELS = Object.freeze({
  review_open: 'Проверка открыта',
  archived_legacy: 'Архив прежнего разбора',
  awaiting_explanation: 'Ожидается пояснение',
  closed_no_violation: 'Закрыто без установления нарушения',
  closed_training_required: 'Разбор завершён · назначена проверка навыка',
  disciplinary_review: 'Дисциплинарное рассмотрение',
  referred_for_review: 'Передано на дополнительное рассмотрение',
});

const codeUrl = 'https://zakon.rada.gov.ua/laws/show/2341-14';
const statuteUrl = 'https://zakon.rada.gov.ua/laws/show/551-14';
const rule = (id, title, articles, inGameRule, requiredEvidence, url = codeUrl) => Object.freeze({
  id, title, enabled: false, activation: 'requires_verified_telemetry',
  realLawReference: Object.freeze({jurisdiction: 'Ukraine', articles, url, referenceOnly: true}),
  inGameRule,
  requiredEvidence: Object.freeze(requiredEvidence),
});

/** Reference catalog, not a criminal classifier. Every rule starts dormant.
 * Explicit obligations and exculpatory context are required before activation. */
export const SERVICE_INVESTIGATION_RULES = Object.freeze([
  rule('discipline', 'Исполнение служебной обязанности', 'Дисциплінарний статут, ст. 45, 84–86',
    'Проверять конкретную обязанность и обстоятельства её исполнения; исход боя не доказывает нарушение.',
    ['explicit_duty', 'acknowledged_duty', 'decision_time_information', 'feasible_action', 'verified_breach', 'exculpatory_review'], statuteUrl),
  rule('order', 'Исполнение законного приказа', 'КК України, ст. 41, 402, 403',
    'Отличать отказ от приказа, невозможность исполнения и изменение обстановки; советы ИИ не являются приказами.',
    ['explicit_lawful_order', 'authenticated_issuer_authority', 'order_acknowledgement', 'feasible_action', 'decision_time_information', 'intent_or_negligence', 'consequences_and_causation', 'exculpatory_review']),
  rule('care', 'Исполнение командирской обязанности', 'КК України, ст. 425',
    'Проверять доказанное нарушение обязанности, а не высокий счёт потерь или проигрыш.',
    ['explicit_duty', 'effective_control', 'decision_time_information', 'feasible_action', 'verified_breach', 'negligence', 'legally_relevant_harm', 'causal_link', 'exculpatory_review']),
  rule('inaction', 'Реакция на нарушение подчинённого', 'КК України, ст. 426',
    'Проверять известное нарушение и реальную возможность вмешательства; простой артиллерии не равен бездействию власти.',
    ['underlying_violation', 'effective_control', 'knowledge_at_time', 'duty_to_act', 'feasible_action', 'intentional_omission', 'applicable_consequences', 'exculpatory_review']),
  rule('means', 'Обстоятельства оставления средств', 'КК України, ст. 427',
    'Уничтожение орудия в бою не равно сдаче; отдельно проверять обусловленность оставления боевой обстановкой.',
    ['entrusted_forces_or_means', 'verified_surrender_or_abandonment', 'decision_time_information', 'absence_of_battlefield_necessity', 'intent', 'exculpatory_review']),
  rule('battlefield', 'Обстоятельства оставления поля боя', 'КК України, ст. 429',
    'Игровой отход, выход из контакта и разрыв соединения не являются доказательством самовольного оставления поля боя.',
    ['active_battle', 'defined_duty_and_authority', 'verified_unauthorized_departure_or_refusal', 'feasible_action', 'intent', 'exculpatory_review']),
  rule('war_law', 'Соблюдение правил ведения войны', 'КК України, ст. 438',
    'Не применять к обычному поражению игровых боевых юнитов; защищённые лица и запрещённые методы пока не моделируются.',
    ['modeled_protected_status_or_prohibited_method', 'specific_applicable_prohibition', 'armed_conflict_nexus', 'verified_act', 'required_mental_element', 'exculpatory_review']),
  rule('command_responsibility', 'Ответственность за подчинённых', 'КК України, ст. 31-1',
    'Не переносить вину подчинённого на комбрига автоматически; плохое решение ИИ само по себе не является преступлением.',
    ['underlying_enumerated_crime', 'effective_command_and_control', 'knowledge_or_should_and_could_know', 'feasible_prevent_report_or_stop_action', 'failure_of_control', 'causal_link', 'exculpatory_review']),
]);

const list = value => Array.isArray(value) ? value : [];
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const text = (value, max = 1800) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const strings = (value, maxItems = 60) => [...new Set(list(value).map(v => text(v, 500)).filter(Boolean))].slice(0, maxItems);
const identifiers = value => strings(list(value).map(v => Number.isFinite(v) ? String(v) : v));
const seconds = value => Number.isFinite(value) && value >= 0 ? value : null;
const time = now => Number.isFinite(now) && now >= 0 ? now : Date.now();
const subjectIdValid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const subjectKinds = new Set(['artillery_loss', 'repeated_attacks', 'unused_reserve', 'command_response']);

/** Only dedicated, evidence-backed review subjects qualify. Successful tactics,
 * general causal hypotheses, losses and battle outcomes never create cases. */
export function serviceReviewSubjects(report) {
  const source = object(report);
  const tactical = source.count > 1 ? source : object(source.tactical);
  if (![1, 2].includes(tactical.reviewSubjectsRevision)) return [];
  const accepted = [], seen = new Set();
  for (const raw of list(tactical.reviewSubjects).slice(0, 40)) {
    const item = object(raw), start = seconds(item.startSeconds), end = seconds(item.endSeconds);
    if (!subjectIdValid(item.id) || seen.has(item.id) || !subjectKinds.has(item.kind) || start === null || end === null || end < start) continue;
    const fields = Object.fromEntries(['title','summary','action','consequence','opportunity','question'].map(key => [key, text(item[key], key === 'title' ? 200 : 1800)]));
    if (Object.values(fields).some(value => !value)) continue;
    const checks = strings(item.checks, 12);
    const evidence = [], evidenceIds = new Set();
    let invalid = !Array.isArray(item.evidence) || !item.evidence.length || item.evidence.length > 60 || !checks.length;
    for (const rawEvidence of list(item.evidence)) {
      const e = object(rawEvidence), at = seconds(e.seconds), until = e.endSeconds == null ? null : seconds(e.endSeconds);
      const id = text(e.id, 160), kind = text(e.kind, 100), description = text(e.description), scope = text(e.scope, 160);
      const validRefs = value => Array.isArray(value) && value.length <= 60 && value.every(ref =>
        typeof ref === 'string' && ref.trim().length > 0 && ref.length <= 160 || Number.isSafeInteger(ref) && ref >= 0);
      if (!id || id !== e.id || evidenceIds.has(id) || !kind || !description || !scope || at === null || at < start || at > end ||
          e.endSeconds != null && (until === null || until < at || until > end) ||
          !validRefs(e.entityIds) || !validRefs(e.eventIds) || !e.entityIds.length && !e.eventIds.length) { invalid = true; break; }
      evidenceIds.add(id);
      const decision=object(e.controllerDecision);
      const validDecision=kind==='controller_artillery_decision'&&['move','blocked','cover'].includes(decision.decision)&&
        ['evacuate_exposed','already_moving','suppressed','redeploying','no_observed_route','engine_rejected','relieve_contact','no_available_cover'].includes(decision.reason)&&
        decision.seconds===at&&Number.isFinite(decision.hp)&&decision.hp>=0&&decision.hp<=9&&
        typeof decision.suppressed==='boolean'&&typeof decision.moving==='boolean'&&Number.isFinite(decision.redeploySeconds)&&decision.redeploySeconds>=0;
      const controllerDecision=validDecision?{seconds:at,decision:decision.decision,reason:decision.reason,hp:decision.hp,suppressed:decision.suppressed,moving:decision.moving,redeploySeconds:decision.redeploySeconds,
        ...(['candidateCount','attemptedCount'].every(key=>decision[key]===undefined||Number.isInteger(decision[key])&&decision[key]>=0&&decision[key]<=100)?Object.fromEntries(['candidateCount','attemptedCount'].filter(key=>decision[key]!==undefined).map(key=>[key,decision[key]])):{}),
        ...(Number.isInteger(decision.target?.col)&&decision.target.col>=0&&decision.target.col<10&&Number.isInteger(decision.target?.row)&&decision.target.row>=0&&decision.target.row<20?{target:{col:decision.target.col,row:decision.target.row}}:{})}:null;
      const orderExecution=kind==='order_execution_audit'?normalizeOrderExecution(e.orderExecution,at,until):null;
      evidence.push({id,kind,seconds:at,endSeconds:until,entityIds:identifiers(e.entityIds),eventIds:identifiers(e.eventIds),description,scope,...(controllerDecision?{controllerDecision}:{}),...(orderExecution?{orderExecution}:{})});
    }
    if (invalid) continue;
    accepted.push({id:item.id,kind:item.kind,...fields,startSeconds:start,endSeconds:end,evidence,checks});
    seen.add(item.id);
  }
  return accepted;
}

/** Build only from an owned stored report. Client-supplied narratives, legal
 * conclusions, status and explanations are never accepted as case evidence. */
export function buildServiceCase(report, options = {}) {
  const source = object(report), battle = object(source.battle);
  const battleId = text(source.id, 200) || text(battle.id, 200);
  if (!battleId) throw new Error('Для проверки нужен идентификатор завершённого боя.');
  const subjects = serviceReviewSubjects(source);
  const subject = options.subjectId === undefined ? subjects[0] : subjects.find(item => item.id === options.subjectId);
  if (!subject) throw Object.assign(new Error(options.subjectId === undefined
    ? 'В этом бою нет эпизодов с достаточными основаниями для служебной проверки.'
    : 'Выбранный предмет проверки не найден в сохранённом отчёте.'), {code: subjects.length ? 'UNKNOWN_REVIEW_SUBJECT' : 'NO_REVIEW_SUBJECT'});
  const mode = options.mode === 'brigade' || source.battleMode === 'brigade' ? 'brigade'
    : options.mode === 'training' || battle.mode === 'training' ? 'training' : 'battalion';
  const now = time(options.now);
  const serviceCase={revision: SERVICE_CASE_REVISION, id: text(options.id, 400) || `service:${mode}:${battleId}:${subject.id}`,
    battleId, mode, status: options.initiator === 'service' ? 'awaiting_explanation' : 'review_open',
    initiator: options.initiator === 'service' ? 'service' : 'player', title: subject.title, summary: subject.summary, subject,
    openedAt: now, updatedAt: now, mainHypothesisId: null,
    difficulty:['basic','tactical','adaptive','exam'].includes(source.difficulty)?source.difficulty:null,
    findings: [], evidence: subject.evidence.map(e => ({...e,entityIds:[...e.entityIds],eventIds:[...e.eventIds]})),
    counterEvidenceIds: [], exculpatoryEvidenceIds: [], exculpatoryChecks: [...subject.checks],
    plan: subject.checks.map((detail, index) => ({id:`subject-check-${index+1}`,title:detail,status:'needs_review',evidenceIds:[],detail})),
    limitations: ['Основания для проверки не устанавливают нарушение. Пояснение командира нужно сопоставить с записью эпизода.'],
    legalAssessment: {qualification: null, automaticSanctions: false, rules: []},
    explanations: [], resolution: null,
    commanderAccount: reconstructCommanderAccount(subject, source),
    workflow: {stage:'awaiting_player', reviewAfterAt:now+86400000}, correctiveTasks: []};
  const inquiry=createCommanderInquiry(serviceCase,now);
  return inquiry?{...serviceCase,commanderInquiry:inquiry}:serviceCase;
}

/** Retire the old generic causal reviews without issuing a verdict. Every
 * original record field, statement and timestamp remains intact. */
export function archiveLegacyServiceCase(serviceCase, options = {}) {
  if (!serviceCase || serviceCase.revision !== 1) return serviceCase;
  return {...serviceCase,revision:SERVICE_CASE_REVISION,status:'archived_legacy',subject:null,
    legacyArchive:{previousRevision:1,previousStatus:serviceCase.status,archivedAt:time(options.now),
      reason:'Прежний общий разбор перенесён в архив: в нём не был выделен конкретный предмет служебной проверки.'}};
}

function openCase(value) {
  if (!value || value.revision !== SERVICE_CASE_REVISION || !['review_open', 'awaiting_explanation'].includes(value.status)) {
    throw new Error('Пояснения принимаются для открытой проверки.');
  }
}

export function requestServiceExplanation(serviceCase, options = {}) {
  openCase(serviceCase);
  return {...serviceCase, status: 'awaiting_explanation', updatedAt: time(options.now)};
}

export function addServiceExplanation(serviceCase, explanation, options = {}) {
  openCase(serviceCase);
  const body = text(explanation, 6000);
  if (!body) throw new Error('Введите пояснение.');
  if (list(serviceCase.explanations).length >= 30) throw new Error('В проверке уже сохранено 30 пояснений.');
  const now = time(options.now);
  return {...serviceCase, status: 'review_open', updatedAt: now,
    explanations: [...serviceCase.explanations, {id: `${serviceCase.id}:explanation:${serviceCase.explanations.length + 1}`,
      at: now, text: body, source: 'player_statement', verification: 'unverified'}]};
}

/** Closing means no violation was established. It does not certify that every
 * tactical decision was optimal, and preserves the review's limitations. */
export function closeServiceCaseNoViolation(serviceCase, options = {}) {
  openCase(serviceCase);
  const now = time(options.now);
  return {...serviceCase, status: 'closed_no_violation', updatedAt: now,
    resolution: {at: now, kind: 'no_violation_established', reason: text(options.reason, 2000)
      || 'Нарушение не установлено. Аналитические выводы сохранены для обучения.'}};
}


/** This is a record reconstruction, never an invented first-person testimony.
 * Brigade reports retain accepted commands and losses, but not the AI's private
 * reasoning or all movement locks. Absence of those facts remains explicit. */
export function reconstructCommanderAccount(subject, report = {}) {
  const evidence = list(subject?.evidence), source = object(report);
  const entities = evidence.flatMap(e => list(e.entityIds));
  const match = entities.map(id => /^brigade-(\d+)-(blue|red)-(?:artillery|command|forces)$/.exec(id)).find(match=>match&&(!source.side||match[2]===source.side));
  const count = [3,5,7,9].includes(source.count) ? source.count : null;
  const sector = match ? Number(match[1]) : null;
  const commanderTarget = match && count && sector < count ? {faction:'friendly',officer:sector+(9-count)/2,sector,side:match[2]} : null;
  return {source:'record_reconstruction', actualStatementAvailable:false, commanderTarget,
    observations:evidence.map(e => ({evidenceId:e.id,text:e.description})),
    limitation:'Собственное пояснение ИИ-комбата в записи отсутствует. Это реконструкция его наблюдаемых действий по журналу, а не показание или объяснение мотивов. Доступность отхода, сведения в момент решения и ограничения управления проверяются отдельно.'};
}

const correctiveSkill = {
  artillery_loss:{kind:'rear',summary:'Проверить сохранение артиллерии при повторном обстреле: своевременную смену позиции, доступность выхода и сохранение огневой поддержки.',criteria:['Сопоставить сохранность орудия и потери на одинаковых контрольных сценариях до и после изменения.','Не принимать изменение при ухудшении результата на независимой контрольной выборке.','В следующих бригадных боях проверять повторение эпизода отдельно: учебный тест не доказывает исправление старого боя.']},
  repeated_attacks:{kind:'concentration',summary:'Проверить прекращение повторных неэффективных атак, подготовку превосходства и выбор другого направления.',criteria:['Сравнить потери и исход на одинаковых сценариях атаки.','Проверить результат на независимых сценариях, не использованных для выбора изменения.']},
  unused_reserve:{kind:'flank',summary:'Проверить своевременное применение резерва и прикрытие опасного направления с учётом времени прибытия.',criteria:['Сравнить потери и исход при своевременном изменении задачи.','Не считать наличие резерва доказательством возможности доставить его вовремя.']},
  command_response:{kind:'rear',summary:'Проверить реакцию на критический сигнал, защиту артиллерии и исполнение доступных приказов в своём районе.',criteria:['Сравнить сохранность орудия, потери и исход на парных сценариях.','Проверить исполнение приказа отдельно от невозможного по текущей обстановке действия.']},
};

/** Statements are evidence about what someone said, not proof that it happened.
 * Preserve their substance and turn specific explanations into checks. Only
 * exact references to existing observations can be linked to record evidence. */
export function reviewServiceStatements(serviceCase) {
  const evidence=list(serviceCase.evidence),subject=serviceCase.subject;
  const inputs=[...list(serviceCase.explanations).slice(0,30),...list(serviceCase.commanderAccount?.statements).slice(0,6)];
  return inputs.map(statement=>{
    const body=text(statement.text,6000),lower=body.toLocaleLowerCase('ru');
    const references=evidence.filter(e=>[e.id,...list(e.eventIds),...list(e.entityIds)].some(id=>
      typeof id==='string'&&id.length>=3&&body.split(/[\s,;:()[\]«»".!?]+/u).includes(id)) ||
      typeof e.description==='string'&&e.description.length>=20&&lower.includes(e.description.toLocaleLowerCase('ru')));
    const checks=[];
    if(/приказ|наказ|распоряж|команд[ауые]/u.test(lower))checks.push('Сопоставить упомянутый приказ с журналом: кто отдал, кому, когда, был ли принят и мог ли быть исполнен.');
    if(/не\s+мог|невозможно|невозможн|неможлив|заблок|блокирован|перекрыт|заблокован|маршрут|путь|шлях/u.test(lower))checks.push('Проверить заявленные ограничения перемещения и доступные пути именно в момент эпизода; поздняя оценка не доказывает возможность отхода.');
    if(/не\s+вид|не\s+знал|не\s+знав|не\s+зна[юв]|развед|розвід|сигнал|обнаруж|виявлен/u.test(lower))checks.push('Проверить, какие сведения и сигналы действительно были доступны командиру до потерь.');
    if(/огн|вогн|прикры|прикрит|поддерж|підтрим/u.test(lower))checks.push('Проверить названную огневую задачу и возможность сохранить поддержку при смене позиции.');
    if(!checks.length)checks.push(`Сопоставить обстоятельства из заявления с эпизодом «${subject?.title??serviceCase.title}»; отдельного подтверждения этих обстоятельств пока нет.`);
    return {id:statement.id,source:statement.source==='commander_archive'?'commander_archive':'player_statement',
      excerpt:body.slice(0,900),truncated:body.length>900||!!statement.truncated,verification:'unverified',
      assessment:references.length?'record_referenced':'requires_verification',evidenceIds:references.map(e=>e.id),
      reason:references.length
        ? `Заявление ссылается на наблюдения ${references.map(e=>e.id).join(', ')}. Подтверждается только наличие этих наблюдений в записи; мотивы, осуществимость действий и виновность из заявления не следуют.`
        : 'В записи пока нет отдельного подтверждения объяснению причин решения. Заявление приобщено и определяет дополнительные вопросы проверки.',
      checks};
  }).filter(statement=>statement.excerpt);
}

/** Complete the factual review instead of parking indefinitely after a statement.
 * Unresolved questions are kept in the verdict; neither player statements nor a
 * damaged gun establish intent, guilt or a legal offence. Corrective training is
 * a testable hypothesis, and only Academy receipts may mark it as completed. */
export function advanceServiceCase(serviceCase, options = {}) {
  if (!serviceCase || serviceCase.revision !== SERVICE_CASE_REVISION || !serviceCase.subject || !['review_open','awaiting_explanation'].includes(serviceCase.status)) return serviceCase;
  const now=time(options.now), hasStatement=list(serviceCase.explanations).length>0;
  const deadline=serviceCase.workflow?.reviewAfterAt ?? serviceCase.openedAt+86400000;
  if (!options.force && !hasStatement && now<deadline) return serviceCase;
  // A request cannot be replaced by silence: finish the controller inquiry first.
  if(serviceCase.commanderInquiry&&serviceCase.commanderInquiry.state!=='answered')return serviceCase;
  const subject=serviceCase.subject, evidence=list(serviceCase.evidence), skill=correctiveSkill[subject.kind];
  const account=serviceCase.commanderAccount ?? reconstructCommanderAccount(subject);
  const controllerAssessment=assessCommanderReply(serviceCase);
  const reviewedStatements=reviewServiceStatements({...serviceCase,commanderAccount:account});
  const statementChecks=strings(reviewedStatements.flatMap(statement=>statement.checks),12);
  const unresolvedChecks=strings([...subject.checks,...statementChecks],24);
  const missing=strings([...(controllerAssessment.findings.length?controllerAssessment.unresolved:[account.limitation]),...unresolvedChecks],30);
  const playerAssessment=hasStatement
    ? `Позиция игрока: «${text(serviceCase.explanations.at(-1)?.text,700)}». Это заявление о причинах решения, которое сопоставлено с записью и включено в вопросы проверки.`
    : 'Пояснение игрока не получено. Его отсутствие не считается признанием или доказательством нарушения.';
  const commanderAssessment=serviceCase.commanderInquiry?.response
    ? 'ВСП получила автоматический аудит контроллера по журналу; наблюдения сопоставлены, непроверенные причины сохранены отдельно. Условие корректирующей подготовки зафиксировано для Академии. Это не личное пояснение комбата.'+(account.actualStatementAvailable?` Архивное пояснение: «${text(account.statements?.at(-1)?.text,700)}». Утверждения проверяются отдельно.`:'')
    : account.actualStatementAvailable
    ? `Архивное пояснение ИИ-комбата: «${text(account.statements?.at(-1)?.text,700)}». Подлинность архивной записи не подтверждает истинность утверждений ИИ.`
    : account.limitation;
  const statementAssessment=`${playerAssessment} ${commanderAssessment}`;
  const conclusion=controllerAssessment.factualConclusion??'insufficient_evidence';
  const noViolation=conclusion==='no_violation';
  const reason=`${subject.consequence} ${controllerAssessment.summary} ${noViolation
    ? 'Проверка принятого приказа завершена без установленного нарушения. Дисциплинарное условие не назначается.'
    : conclusion==='order_breach_supported'
    ? 'Установлен конкретный сбой исполнения принятого и выполнимого приказа. ВСП задаёт условие исправления и передаёт комбата Академии; исполнение требует действующего навыка и подтверждения в следующих боях. Личная вина из игрового сбоя не выводится.'
    : 'Данных для вывода о нарушении недостаточно: нарушение служебной обязанности и личная вина не установлены. Академии передаётся проверяемая задача улучшения конкретного комбата; ВСП контролирует подтверждение навыка и его применение в следующих боях.'}`;
  const task={id:`${serviceCase.id}:corrective:${subject.kind}`,kind:skill.kind,summary:skill.summary,
    evidenceIds:evidence.map(e=>e.id),commanderTarget:account.commanderTarget,difficulty:serviceCase.difficulty??null,status:'pending',lessonIds:[],
    acceptanceCriteria:[...skill.criteria,...statementChecks,'Академия подтверждает изменение на максимальной сложности; проверенная версия должна оставаться применимой к текущим настройкам.','ВСП сопоставляет два последующих завершённых боя комбрига на уровне «Экзамен» с подходящей ситуацией и точной применённой версией поведения. Повтор подтверждённой ошибки возвращает задачу Академии.'],createdAt:now,
    obligation:{taskId:`${serviceCase.id}:corrective:${subject.kind}`,commanderId:account.commanderTarget?`${account.commanderTarget.faction}:${account.commanderTarget.officer}`:null,
      mode:serviceCase.mode,difficulty:serviceCase.difficulty??null,instruction:correctiveDuty(subject.kind),
      inquiryId:serviceCase.commanderInquiry?.id??null,acknowledgedAt:serviceCase.commanderInquiry?.response?.acknowledgement?.at??null}};
  return {...serviceCase,status:noViolation?'closed_no_violation':'closed_training_required',updatedAt:now,commanderAccount:account,
    workflow:{stage:'resolved',reviewAfterAt:deadline,completedAt:now},
    findings:[{id:`${serviceCase.id}:recorded-episode`,category:'causal_hypothesis',status:'supported',claim:subject.consequence,
      mechanism:subject.action,reason:'Подтверждается перечисленными наблюдениями; причинность всего поражения и вина не установлены.',
      evidenceIds:evidence.map(e=>e.id),counterEvidenceIds:[],missingEvidence:missing,episodeId:subject.id,outcomeLinked:false},
      ...controllerAssessment.findings.map(finding=>({id:`${serviceCase.id}:${finding.kind}`,category:'causal_hypothesis',status:'supported',claim:finding.claim,
        mechanism:'Сохранённое решение исполнительного контроллера сопоставлено с его ответом ВСП.',reason:'Подтверждены только действие и ограничения в записанный момент; личная вина из них не следует.',evidenceIds:finding.evidenceIds,counterEvidenceIds:[],missingEvidence:controllerAssessment.unresolved,episodeId:subject.id,outcomeLinked:false}))],
    plan:[...serviceCase.plan.map(step=>({...step,status:'needs_evidence',detail:`Дополнительный вопрос: ${step.title} Установленные действия и ограничения приведены в выводах по ответу комбата; незаписанные обстоятельства не считаются установленными.`,evidenceIds:[]})),
      ...controllerAssessment.findings.map(finding=>({id:`decision-check-${finding.kind}`,title:finding.claim,status:'available',evidenceIds:finding.evidenceIds,detail:'Сопоставлено с ответом ИИ-комбата и записью его контроллера.'})),
      ...statementChecks.filter(check=>!serviceCase.plan.some(step=>step.title===check)).map((check,index)=>({id:`statement-check-${index+1}`,title:check,status:'needs_evidence',evidenceIds:[],detail:'Вопрос добавлен по содержанию приобщённых пояснений; ответ ещё не подтверждён журналом.'}))],
    limitations:missing,correctiveTasks:noViolation?[]:[task],
    resolution:{at:now,kind:noViolation?'no_violation_established':conclusion==='order_breach_supported'?'training_required_order_breach':'training_required_no_violation_established',factualConclusion:conclusion,reason,controllerAssessment,statementAssessment,reviewedStatements,evidenceIds:evidence.map(e=>e.id),unresolvedChecks}};
}
