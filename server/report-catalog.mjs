/** Metadata-only, keyset-paginated view. Full archives are read by explicit id. */
export async function readReportCatalog(db,uid,kind,url){
 const staff=kind==='staff',table=staff?'brigade_reports':'enemy_battle_reports';
 const query=(url.searchParams.get('q')??'').trim(),limit=Number(url.searchParams.get('limit')??50);
 const fail=()=>{throw Object.assign(new Error('Неверная страница отчётов'),{status:400})};
 if(query.length>120||!Number.isSafeInteger(limit)||limit<1||limit>100)fail();
 let cursor=null;const raw=url.searchParams.get('cursor');
 if(raw){try{cursor=JSON.parse(atob(raw));if(!Array.isArray(cursor)||cursor.length!==2||!Number.isFinite(cursor[0])||typeof cursor[1]!=='string'||!/^[A-Za-z0-9_-]{4,140}$/.test(cursor[1]))fail()}catch{fail()}}
 const at=staff?"COALESCE(json_extract(payload,'$.finishedAt'),updated_at)":'finished_at';
 const fields="id,json_extract(payload,'$.title') AS title,json_extract(payload,'$.side') AS side,json_extract(payload,'$.count') AS count,json_extract(payload,'$.durationSeconds') AS durationSeconds,COALESCE(json_extract(payload,'$.experienceRevision'),0) AS experienceRevision";
 const rows=(await db.prepare(`SELECT ${fields},${at} AS finishedAt FROM ${table} WHERE uid=? AND json_valid(payload)
  AND (?='' OR instr(COALESCE(json_extract(payload,'$.title'),''),?)>0 OR instr(id,?)>0)
  ${cursor?`AND (${at}<? OR (${at}=? AND id<?))`:''} ORDER BY ${at} DESC,id DESC LIMIT ?`).bind(uid,query,query,query,...(cursor?[cursor[0],cursor[0],cursor[1]]:[]),limit+1).all()).results??[];
 const page=rows.slice(0,limit),last=page.at(-1);
 const learned=(await db.prepare(`SELECT id FROM ${table} WHERE uid=? AND json_valid(payload) AND json_extract(payload,'$.experienceRevision')=1${staff?" AND json_extract(payload,'$.count')<>1":''}`).bind(uid).all()).results??[];
 return {reports:page,experienceIds:learned.map(r=>r.id),cursor:rows.length>limit&&last?btoa(JSON.stringify([last.finishedAt,last.id])):null};
}
