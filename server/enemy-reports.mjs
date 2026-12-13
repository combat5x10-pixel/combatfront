import {staffBattalionReportProblem,reportProblemDetails,validReportId} from '../shared/report-schema.mjs';
import {decodeStoredReport,saveStoredReport} from './report-storage.mjs';
import {readReportCatalog} from './report-catalog.mjs';
import {runReportProjectionMaintenance} from './report-projections.mjs';
const enemyReportFail=(status,message)=>{throw Object.assign(new Error(message),{status})};
export function validStaffBattalionReport(p){return staffBattalionReportProblem(p)===null}
export function enemyBattleReportProblem(p){
 const problem=staffBattalionReportProblem(p);if(problem)return problem;
 if(p.notes.length!==0)return 'Учебный отчёт для противника не должен содержать штабные заметки.';
 if(p.battle.mode!=='training')return 'Для этого чата требуется отчёт учебного боя.';
 if(!/^TRAIN-[A-Za-z0-9-]{1,100}$/.test(p.id))return 'Некорректный идентификатор учебного боя.';
 return null;
}
export function validEnemyBattleReport(p){return enemyBattleReportProblem(p)===null}
export async function handleEnemyReports({request,db,uid,body,url}){
 if(request.method==='POST'){
  const problem=enemyBattleReportProblem(body?.report);if(problem)throw Object.assign(new Error('Проверьте отчёт учебного боя «Комбат»: '+problem),{status:400,...reportProblemDetails(problem,body.report)});
  const p=body.report;
  const {report:saved}=await saveStoredReport(db,uid,p,'enemy');
  // Primary commit is final even when a projection is temporarily unavailable.
  try{const projection=await runReportProjectionMaintenance(db,uid,{reportId:saved.id,kind:'enemy'});return {saved:true,projection,serviceReview:projection.serviceReview,...(projection.pending?{serviceReviewPending:true}:{})}}
  catch{return {saved:true,serviceReviewPending:true}}
 }
 const id=url.searchParams.get('id');if(id){const r=await db.prepare('SELECT payload FROM enemy_battle_reports WHERE uid=? AND id=?').bind(uid,id).first();if(!r)enemyReportFail(404,'Отчёт не найден');return {report:await decodeStoredReport(r.payload)}}
 return readReportCatalog(db,uid,'enemy',url);
}
export async function enemySelectedReport(db,uid,body){
 const id=body.reportId??body.replyTo?.reportId;if(!id)return null;
 if(!validReportId(id))enemyReportFail(400,'Проверьте выбранный отчёт');
 const sql=body.mode==='battalion'?'SELECT id,payload FROM enemy_battle_reports WHERE uid=? AND id=?':'SELECT id,payload,notes FROM brigade_reports WHERE uid=? AND id=?';
 const row=await db.prepare(sql).bind(uid,id).first();if(!row)enemyReportFail(404,'Отчёт не найден для выбранного режима. Выберите бой в разделе «Отчёты».');
 const report=await decodeStoredReport(row.payload),canonical=row.id??id;
 if(report.id!=null&&report.id!==canonical)enemyReportFail(503,'Идентификатор сохранённого отчёта не соответствует выбранному бою.');
 if(body.mode==='brigade'&&report.count===1)enemyReportFail(404,'Отчёт не найден для выбранного режима.');return {...report,id:canonical,...(row.notes?{notes:JSON.parse(row.notes)}:{})};
}
