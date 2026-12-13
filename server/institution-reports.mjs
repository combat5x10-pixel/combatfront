import {validReportId} from '../shared/report-schema.mjs';
import { decodeStoredReport } from './report-storage.mjs';
import { institutionReportEvidence } from './institution-context.mjs';

/** Staff reads the owner's actual battle reports, not just the learned-memory
 * summaries. Explicit attachments are resolved by identity, never by client text. */
export async function institutionReports(db, uid, selection = {}) {
 const table = source => source === 'enemy-reports' ? 'enemy_battle_reports' : 'brigade_reports';
 const read = async (source,id) => {
  const columns=source==='reports'?'payload,notes':'payload';
  const row=await db.prepare(`SELECT ${columns} FROM ${table(source)} WHERE uid=? AND id=?`).bind(uid,id).first();
  if(!row)return null;
  const full=await decodeStoredReport(row.payload);
  return institutionReportEvidence({...full,...(row.notes?{notes:JSON.parse(row.notes)}:{}),reportSource:source});
 };
 if (selection.reportId !== undefined) {
  if (!validReportId(selection.reportId)
    || !['reports','enemy-reports'].includes(selection.reportSource))
   throw Object.assign(new Error('Выберите отчёт для разбора.'), {status:400});
  const report = await read(selection.reportSource,selection.reportId);
  if (!report) throw Object.assign(new Error('Этот отчёт ещё не получен сервером. Повторите прикрепление отчёта.'), {status:404});
  return [report];
 }
 const index=[];
 for (const source of ['reports','enemy-reports']) {
  const rows=(await db.prepare(`SELECT id,json_extract(payload,'$.finishedAt') AS finished_at FROM ${table(source)} WHERE uid=? ORDER BY finished_at DESC LIMIT 4`).bind(uid).all()).results??[];
  for(const row of rows)index.push({...row,source});
 }
 const unique=index.sort((a,b)=>b.finished_at-a.finished_at).filter((row,i,all)=>all.findIndex(other=>other.id===row.id)===i).slice(0,4),reports=[];
 for(const item of unique){
  const report=await read(item.source,item.id);
  if(report)reports.push(report);
 }
 return reports;
}
