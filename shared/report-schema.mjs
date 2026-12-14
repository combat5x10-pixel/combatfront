/** One transport contract for generated and historical battle reports. */
export const MAX_REPORT_BYTES = 16 * 1024 * 1024;
export const MAX_REPORT_REQUEST_BYTES = MAX_REPORT_BYTES + 65536;
export const REPORT_STORAGE_KEY = '_storedReport';
// Online Комбат rooms use four-character codes; keep existing battle identities.
export const validReportId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{4,140}$/.test(value);
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' && value.length <= max;
export const reportByteLength = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).byteLength;
export function reportCommonProblem(p) {
 if (!object(p)) return 'Отсутствуют данные отчёта.';
 if (p[REPORT_STORAGE_KEY] !== undefined) return 'Служебный формат архива нельзя отправлять как отчёт.';
 if (!validReportId(p.id)) return 'Некорректный идентификатор отчёта.';
 if (!['blue', 'red'].includes(p.side)) return 'Не указана сторона игрока.';
 if (!Number.isFinite(p.finishedAt) || !Number.isFinite(p.durationSeconds) || p.durationSeconds < 0) return 'Некорректное время или длительность боя.';
 if (!text(p.title, 200)) return 'Некорректный или слишком длинный заголовок отчёта.';
 if (!text(p.conclusion, 64000)) return 'Некорректный или слишком длинный вывод отчёта.';
 // Every observed group creates an insight. A busy battle legitimately has
 // hundreds; the former 150-item cap rejected the game's own report output.
 if (!Array.isArray(p.insights) || p.insights.length > 20000 || !p.insights.every(i => object(i) && (p.count !== 1 && i.title === undefined || text(i.title, 12000)) && text(i.observation, 1000000) && (i.recommendation === undefined || text(i.recommendation, 64000)))) return 'Некорректный список эпизодов боя.';
 if (!Array.isArray(p.notes) || p.notes.length > 100) return 'Некорректный список заметок отчёта.';
 try { if (reportByteLength(p) > MAX_REPORT_BYTES) return 'Отчёт превышает допустимый размер 16 МБ.'; }
 catch { return 'Некорректный формат данных отчёта.'; }
 return null;
}
export function staffBattalionReportProblem(p) {
 const problem = reportCommonProblem(p); if (problem) return problem;
 if (p.battleMode !== 'battalion' || p.count !== 1) return 'Требуется отчёт одного боя режима «Комбат».';
 if (!object(p.battle) || !['training', 'online', undefined].includes(p.battle.mode) || typeof p.battle.mapId !== 'string') return 'Некорректные данные боя.';
 if (!['victory', 'defeat', 'draw', 'abandoned'].includes(p.battle.outcome)) return 'Неизвестный исход боя.';
 if (p.battle.id !== p.id || p.battle.side !== p.side) return 'Отчёт и запись боя не совпадают.';
 if (!Array.isArray(p.events) || p.events.length !== 0) return 'Некорректный формат событий одиночного боя.';
 if (p.orderJournal !== undefined && !orderJournalValid(p.orderJournal)) return 'Некорректный журнал приказов боя.';
 return null;
}
/** Packed order journal, revision 1 (src/game/orderJournal.ts). Optional:
 * reports saved before 14.12.2026 have none. */
export function orderJournalValid(j) {
 if (!object(j) || j.revision !== 1 || !Number.isInteger(j.cols) || j.cols < 1 || typeof j.complete !== 'boolean' || !Number.isSafeInteger(j.count) || j.count < 0 || j.count > 200000) return false;
 return ['dt', 'ms', 'k', 'f', 'to', 'p'].every(key => Array.isArray(j[key]) && j[key].length === j.count && j[key].every(n => typeof n === 'number' && Number.isFinite(n)))
  && j.k.every(n => Number.isInteger(n) && n >= 0 && n < 16);
}
export function staffReportProblem(p) {
 if (p?.count === 1) return staffBattalionReportProblem(p);
 const problem = reportCommonProblem(p); if (problem) return problem;
 if (![3, 5, 7, 9].includes(p.count)) return 'Некорректное число районов обороны.';
 if (!p.insights.every(i => text(i.id, 240) && Number.isFinite(i.seconds) && i.seconds >= 0 && Number.isInteger(i.sector) && i.sector >= 0 && i.sector < p.count)) return 'Некорректные координаты эпизодов боя.';
 return null;
}

/** Structured validation preserves the existing human explanations and gives
 * repair tools an exact rejected field. Array errors identify their parent. */
export function reportProblemDetails(message, report) {
 const fields = {
  'Отсутствуют данные отчёта.':'report',
  'Служебный формат архива нельзя отправлять как отчёт.':'report._storedReport',
  'Некорректный идентификатор отчёта.':'report.id',
  'Не указана сторона игрока.':'report.side',
  'Некорректное время или длительность боя.':'report.finishedAt|report.durationSeconds',
  'Некорректный или слишком длинный заголовок отчёта.':'report.title',
  'Некорректный или слишком длинный вывод отчёта.':'report.conclusion',
  'Некорректный список эпизодов боя.':'report.insights',
  'Некорректный список заметок отчёта.':'report.notes',
  'Отчёт превышает допустимый размер 16 МБ.':'report',
  'Некорректный формат данных отчёта.':'report',
  'Требуется отчёт одного боя режима «Комбат».':'report.count|report.battleMode',
  'Некорректные данные боя.':'report.battle',
  'Неизвестный исход боя.':'report.battle.outcome',
  'Отчёт и запись боя не совпадают.':'report.battle.id|report.battle.side',
  'Некорректный формат событий одиночного боя.':'report.events',
  'Некорректный журнал приказов боя.':'report.orderJournal',
  'Некорректное число районов обороны.':'report.count',
  'Некорректные координаты эпизодов боя.':'report.insights',
  'Учебный отчёт для противника не должен содержать штабные заметки.':'report.notes',
  'Для этого чата требуется отчёт учебного боя.':'report.battle.mode',
  'Некорректный идентификатор учебного боя.':'report.id',
 };
 let field=fields[message]??'report';
 if(report&&typeof report==='object'){
  if(field==='report.finishedAt|report.durationSeconds')field=Number.isFinite(report.finishedAt)?'report.durationSeconds':'report.finishedAt';
  if(field==='report.count|report.battleMode')field=report.count===1?'report.battleMode':'report.count';
  if(field==='report.battle.id|report.battle.side')field=report.battle?.id===report.id?'report.battle.side':'report.battle.id';
  if(message==='Некорректный список эпизодов боя.'&&Array.isArray(report.insights)&&report.insights.length<=20000){
   const index=report.insights.findIndex(i=>!object(i)||!((report.count!==1&&i.title===undefined)||text(i.title,12000))||!text(i.observation,1000000)||!(i.recommendation===undefined||text(i.recommendation,64000)));
   if(index>=0){const item=report.insights[index];field=`report.insights[${index}]`;
    if(object(item))field+=!((report.count!==1&&item.title===undefined)||text(item.title,12000))?'.title':!text(item.observation,1000000)?'.observation':'.recommendation';
   }
  }
 }
 return {code:'REPORT_VALIDATION',field,retryable:false};
}
