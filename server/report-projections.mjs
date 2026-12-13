import {decodeStoredReport} from './report-storage.mjs';
import {rememberBattle} from './commander-memory.mjs';
import {syncRegistryReport,backfillRegistry} from './player-registry.mjs';
import {syncServiceInvestigations,maintainServiceReadModels} from './service-investigations.mjs';

/** Durable, bounded delivery. Existing consumers are idempotent upserts. A
 * newer revision keeps the lease of an older in-flight attempt until it ends,
 * and completion is fenced by both the revision and the lease token. */
export async function runReportProjectionMaintenance(db,uid,{now=Date.now(),limit=3,reportId,kind,readModels=false}={}){
 limit=Math.max(1,Math.min(3,Number.isSafeInteger(limit)?limit:3));
 let rows;
 try{rows=(await db.prepare(`SELECT * FROM report_projection_outbox WHERE uid=? AND state='pending' AND next_attempt_at<=? AND lease_until<=?
  ${reportId?'AND report_id=?':''} ${kind?'AND kind=?':''} ORDER BY updated_at,report_id,consumer LIMIT ?`).bind(uid,now,now,...(reportId?[reportId]:[]),...(kind?[kind]:[]),limit).all()).results??[]}
 catch(error){
  if(!/no such table:\s*(?:main\.)?report_projection_outbox\b/i.test(String(error?.message)))throw error;
  console.warn(JSON.stringify({event:'report_projection_unavailable',reason:'schema_not_applied'}));
  return {completed:0,failed:0,pending:null,unavailable:'schema_not_applied'};
 }
 let completed=0,failed=0;const serviceReview={created:0,eligible:0,caseIds:[]};
 for(const row of rows){
  const token=crypto.randomUUID();
  const claim=await db.prepare("UPDATE report_projection_outbox SET lease_token=?,lease_until=?,attempts=attempts+1 WHERE uid=? AND kind=? AND report_id=? AND consumer=? AND source_hash=? AND state='pending' AND lease_until<=? AND next_attempt_at<=?")
   .bind(token,now+60000,uid,row.kind,row.report_id,row.consumer,row.source_hash,now,now).run();
  if(!claim.meta?.changes)continue;
  try{
   const table=row.kind==='staff'?'brigade_reports':'enemy_battle_reports';
   const saved=await db.prepare(`SELECT payload${row.kind==='staff'?',notes':''} FROM ${table} WHERE uid=? AND id=?`).bind(uid,row.report_id).first();
   if(!saved)throw Error('report_missing');
   const report=await decodeStoredReport(saved.payload);
   if(row.consumer==='memory'&&(row.kind!=='staff'||report.count!==1))await rememberBattle(db,uid,{...report,...(saved.notes?{notes:JSON.parse(saved.notes)}:{})},row.kind==='staff'?'brigade':'battalion');
   if(row.consumer==='registry')await syncRegistryReport(db,uid,report,now);
   if(row.consumer==='service'){
    const result=await syncServiceInvestigations(db,uid,report,{now});
    serviceReview.created+=result.created;serviceReview.eligible+=result.eligible;serviceReview.caseIds.push(...result.caseIds);
   }
   const result=await db.prepare("UPDATE report_projection_outbox SET state='done',lease_until=0,lease_token=NULL,error_code=NULL WHERE uid=? AND kind=? AND report_id=? AND consumer=? AND source_hash=? AND lease_token=?")
    .bind(uid,row.kind,row.report_id,row.consumer,row.source_hash,token).run();
   if(result.meta?.changes)completed++;
   else {
    await db.prepare('UPDATE report_projection_outbox SET lease_until=0,lease_token=NULL WHERE uid=? AND kind=? AND report_id=? AND consumer=? AND lease_token=?').bind(uid,row.kind,row.report_id,row.consumer,token).run();
    // An expired old worker can finish after a newer revision was delivered.
    // Requeue the latest revision so that late side effects converge again.
    await db.prepare("UPDATE report_projection_outbox SET state='pending',next_attempt_at=0 WHERE uid=? AND kind=? AND report_id=? AND consumer=? AND source_hash<>?").bind(uid,row.kind,row.report_id,row.consumer,row.source_hash).run();
   }
  }catch{
   failed++;
   await db.prepare("UPDATE report_projection_outbox SET lease_until=0,lease_token=NULL,next_attempt_at=?,error_code='projection_failed' WHERE uid=? AND kind=? AND report_id=? AND consumer=? AND source_hash=? AND lease_token=?")
    .bind(now+Math.min(300000,1000*2**Math.min(8,row.attempts??0)),uid,row.kind,row.report_id,row.consumer,row.source_hash,token).run();
  }
 }
 if(readModels){await maintainServiceReadModels(db,uid,{now});await backfillRegistry(db,now,20);}
 const pending=Number((await db.prepare(`SELECT COUNT(*) AS n FROM report_projection_outbox WHERE uid=? AND state='pending' ${reportId?'AND report_id=?':''} ${kind?'AND kind=?':''}`).bind(uid,...(reportId?[reportId]:[]),...(kind?[kind]:[])).first())?.n??0);
 return {completed,failed,pending,serviceReview};
}
