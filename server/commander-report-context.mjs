import {validReportId} from '../shared/report-schema.mjs';

/** Read the last intentional attachment in this exact conversation, including a
 * clear marker. The last 60 displayed messages need not contain that attachment.
 * Assistant assertions and failed uploads are never attachment authority. A
 * valid selection remains selected even if the later model reply fails. */
export async function readCommanderReportContext(db,uid,session,thread){
 if(typeof session!=='string'||!/^[\w-]{5,140}$/.test(session))return undefined;
 const table=thread.startsWith('enemy:battalion:')?'enemy_battle_reports':'brigade_reports';
 const validStoredId=path=>`(json_type(m.payload,'${path}')='text' AND length(json_extract(m.payload,'${path}')) BETWEEN 4 AND 140 AND json_extract(m.payload,'${path}') NOT GLOB '*[^A-Za-z0-9_-]*')`;
 const row=await db.prepare(`SELECT json_type(m.payload,'$.reportId') AS marker,
 json_extract(m.payload,'$.reportId') AS reportId,json_extract(m.payload,'$.report.id') AS snapshotId
 FROM messenger_messages m JOIN messenger_sessions s ON s.uid=m.uid AND s.id=m.session
 LEFT JOIN messenger_turns t ON t.uid=m.uid AND t.id=m.id AND t.session=m.session AND t.thread=s.thread
 WHERE m.uid=? AND m.session=? AND s.thread=? AND json_extract(m.payload,'$.role')='user'
 AND (json_type(m.payload,'$.reportId')='null' OR
 ((${validStoredId('$.reportId')} OR ${validStoredId('$.report.id')})
 AND (t.state='complete' OR json_type(m.payload,'$.report.id')='text' OR
 EXISTS(SELECT 1 FROM ${table} r WHERE r.uid=m.uid AND r.id=json_extract(m.payload,'$.reportId')))))
 ORDER BY m.seq DESC LIMIT 1`).bind(uid,session,thread).first();
 if(!row)return undefined;
 if(row.marker==='null')return null;
 const id=validReportId(row.reportId)?row.reportId:row.snapshotId;
 return validReportId(id)?id:undefined;
}

export async function resolveCommanderReportId({db,uid,body,thread}){
 // null is an explicit detach. It must not resurrect a quoted or old report.
 if(body.reportId!==undefined)return body.reportId;
 if(body.replyTo?.reportId!==undefined)return body.replyTo.reportId;
 return (await readCommanderReportContext(db,uid,body.archive?.session,thread))??null;
}
