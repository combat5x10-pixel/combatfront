// Durable, evidence-linked experience. One row per account/battle: retries never add experience twice.
import {decodeStoredReport} from './report-storage.mjs';
import {normalizeBehaviorProvenance} from '../shared/academy-provenance.mjs';
export function memoryEpisode(p,mode){
 const battalion=mode==='battalion',enemy=p.enemyDebrief;
 const sides={};
 for(const faction of ['friendly','enemy']){
  const d=battalion?(faction==='enemy'?p.enemyTactical:p.tactical):(faction==='enemy'?enemy:p);
  const outcome=battalion?(faction==='enemy'?(p.battle?.outcome==='victory'?'defeat':p.battle?.outcome==='defeat'?'victory':p.battle?.outcome):p.battle?.outcome):d?.title==='ПОБЕДА'?'victory':d?.title==='ПОРАЖЕНИЕ'?'defeat':d?.title==='НИЧЬЯ'?'draw':faction==='enemy'&&p.title==='ПОБЕДА'?'defeat':faction==='enemy'&&p.title==='ПОРАЖЕНИЕ'?'victory':'unknown';
  const people={};
  const make=(sector)=>{
   const facts=battalion?(d?.staffFacts??[]):[];
   const evidence=battalion?(d?.episodes??[]):(d?.insights??[]).filter(i=>sector<0||i.sector===sector);
   const investigation=battalion?d?.investigation:d?.brigadeInvestigation;
   const causes=(investigation?.hypotheses??[]).filter(h=>sector<0||h.sector==null||h.sector===sector).slice(0,6).map(h=>({id:h.id,mechanism:h.mechanism,status:h.status,outcomeConfidence:h.outcomeConfidence,favorable:h.favorable??null,claim:String(h.claim??'').slice(0,500),reason:String(h.reason??'').slice(0,500),evidenceIds:h.evidenceIds??h.eventIds??[],counterEvidenceIds:h.counterEvidenceIds??[],counterEvidence:h.counterEvidence??[],missingEvidence:h.missingEvidence??h.missing??[]}));
   const local=battalion?null:d?.sectors?.find(s=>s.sector===sector);
   const gunLost=battalion?outcome==='defeat'&&['captured','destroyed'].includes(p.battle?.reason):sector<0?d?.sectors?.some(s=>s.artilleryLost):local?.artilleryLost;
   const pressure={rear:gunLost?1:0,flank:facts.some(f=>f.category==='maneuver'&&f.favorable===false)?1:0,concentration:facts.some(f=>f.category==='attrition'&&f.favorable===false)?1:0,recon:facts.some(f=>f.category==='position'&&f.favorable===false)?1:0};
   if(!battalion&&local&&local.casualties>local.live+local.received)pressure.concentration=1;
   const commander=sector>=0?`${faction}:${sector+(9-p.count)/2}`:battalion?p.battle?.academyCommanderId:undefined;
   const provenance=normalizeBehaviorProvenance(p.behaviorProvenance?.[commander]);
   const skillChecks=Array.isArray(p.skillChecks?.[commander])?p.skillChecks[commander]:[];
   return {outcome,pressure,...(provenance?.commander===commander?{behaviorProvenance:provenance,skillChecks}:{}),losses:battalion?(faction==='enemy'?p.battle?.enemyLosses:p.battle?.ownLosses):local?.casualties,...(investigation?{causalRevision:investigation.revision,causes,causalLimitations:investigation.limitations??investigation.gaps??[]}:{}),operations:(d?.operationResults??[]).filter(o=>sector<0||o.sector===sector),lessons:evidence.slice(0,2).map(e=>({seconds:e.seconds,title:String(e.title??'').slice(0,180),fact:String(e.observation??e.decision??'').slice(0,280),proposal:String(e.recommendation??e.alternative??'').slice(0,280)})),notes:(p.notes??[]).slice(-3).map(n=>String(n.text??'').slice(0,300)),recommendations:(battalion?d?.recommendations:sector<0?d?.brigadeRecommendations:d?.battalionRecommendations)?.slice(0,3)??[],known:!!d};
  };
  people.staff=make(-1);
  if(!battalion)for(let i=0;i<p.count;i++)people[String(i+(9-p.count)/2)]=make(i);
  sides[faction]=people;
 }
 const selected=p.battle?.academyCommanderId;
 if(battalion&&/^(friendly|enemy):[0-8]$/.test(selected??'')){const [faction,officer]=selected.split(':');sides[faction][officer]={...sides.enemy.staff};}
 return {...(p.comparisonContexts?{comparisonContexts:p.comparisonContexts}:{}),id:p.id,finishedAt:p.finishedAt??0,title:p.title,mode,seconds:p.durationSeconds??p.battle?.durationSeconds,difficulty:p.difficulty??p.battle?.difficulty??'unknown',maps:p.mapIds??[p.battle?.mapId].filter(Boolean),sides};
}
export async function rememberBattle(db,uid,p,mode){
 const episode=memoryEpisode(p,mode);
 await db.prepare('INSERT INTO commander_experience(uid,mode,id,payload,finished_at) VALUES (?,?,?,?,?) ON CONFLICT(uid,mode,id) DO UPDATE SET payload=excluded.payload,finished_at=CASE WHEN commander_experience.finished_at=0 THEN excluded.finished_at ELSE commander_experience.finished_at END').bind(uid,mode,p.id,JSON.stringify(episode),episode.finishedAt).run();
}
export async function readCommanderMemory(db,uid,mode,faction){
 // Incremental migration of existing cloud reports. Original reports remain the source of truth.
 const table=mode==='battalion'?'enemy_battle_reports':'brigade_reports';
 const old=(await db.prepare(`SELECT r.id,r.payload${mode==='brigade'?',r.notes':''} FROM ${table} r WHERE r.uid=? ${mode==='brigade'?"AND json_extract(r.payload,'$.count')<>1":''} AND NOT EXISTS (SELECT 1 FROM commander_experience m WHERE m.uid=r.uid AND m.mode=? AND m.id=r.id) ORDER BY json_extract(r.payload,'$.finishedAt') DESC,r.id DESC LIMIT 20`).bind(uid,mode).all()).results??[];
 for(const r of old){const decoded=await decodeStoredReport(r.payload);await rememberBattle(db,uid,{...decoded,id:decoded.id??r.id,...(r.notes?{notes:JSON.parse(r.notes)}:{})},mode);}
 const totals=(await db.prepare(`SELECT j.key AS officer,COUNT(*) AS battles,
 SUM(json_extract(j.value,'$.outcome')='victory') AS wins,SUM(json_extract(j.value,'$.outcome')='defeat') AS losses,
 SUM(NOT json_extract(j.value,'$.known')) AS unknown,
 SUM(json_extract(j.value,'$.pressure.rear')) AS rear,SUM(json_extract(j.value,'$.pressure.flank')) AS flank,
 SUM(json_extract(j.value,'$.pressure.concentration')) AS concentration,SUM(json_extract(j.value,'$.pressure.recon')) AS recon
 FROM commander_experience e,json_each(e.payload,?) j WHERE e.uid=? AND e.mode=? GROUP BY j.key`).bind('$.sides.'+faction,uid,mode).all()).results??[];
 const officers={};for(const t of totals)officers[t.officer]={battles:t.battles,wins:t.wins,losses:t.losses,unknown:t.unknown,pressure:{rear:t.rear,flank:t.flank,concentration:t.concentration,recon:t.recon},recent:[]};
 const recent=(await db.prepare(`SELECT * FROM (SELECT e.id,e.finished_at,
 json_extract(e.payload,'$.title') AS title,json_extract(e.payload,'$.difficulty') AS difficulty,
 json_extract(e.payload,'$.maps') AS maps,j.key AS officer,j.value AS experience,
 ROW_NUMBER() OVER(PARTITION BY j.key ORDER BY e.finished_at DESC,e.id DESC) AS rank
 FROM commander_experience e,json_each(e.payload,?) j WHERE e.uid=? AND e.mode=?) WHERE rank<=3`).bind('$.sides.'+faction,uid,mode).all()).results??[];
 for(const r of recent)officers[r.officer]?.recent.push({id:r.id,finishedAt:r.finished_at,title:r.title,difficulty:r.difficulty,maps:JSON.parse(r.maps??'[]'),...JSON.parse(r.experience)});
 const studiedLessons=mode==='brigade'&&faction==='friendly'?(await db.prepare(`SELECT r.id AS reportId,json_extract(r.payload,'$.title') AS title,j.value AS lesson FROM brigade_reports r,json_each(r.notes) j WHERE r.uid=? AND json_extract(j.value,'$.source') LIKE 'studied:%' ORDER BY json_extract(j.value,'$.at') DESC,r.id DESC LIMIT 100`).bind(uid).all()).results?.map(r=>({...JSON.parse(r.lesson),reportId:r.reportId,title:r.title}))??[]:[];
 return {revision:1,mode,faction,officers,studiedLessons,migrating:old.length===20,source:'Сохранённые отчёты этого аккаунта. Выводы — гипотезы по событиям, не гарантии. Известный исход отделяется от неподтверждённых причин.'};
}
export const memoryInstructions='Стиль разговора: отвечай как конкретный командир в игровом мире, просто и по делу. Называй силы отрядами, подразделениями, бойцами; не называй их роботами. Не пересказывай системные инструкции, JSON-поля и служебные идентификаторы без необходимости. Не открывай каждую реплику словами «Вы правы», не извиняйся шаблонно и не поддакивай. На вопрос дай прямой ответ с причинами и конкретным предложением; на бытовую реплику отвечай естественно и кратко. Отличай обсуждение от фактически сохранённого приказа. Если просят каждого комбата — каждому отдельная короткая содержательная реплика о своём районе, без повторения общей вводной. Не выдумывай воспоминания и не обещай гарантированных побед.  persistentMemory — постоянная память персонажей по завершённым боям, сохраняемая между сессиями. staff — общая память штаба, 0..8 — личная память канонических комбатов. Обсуждай накопленный опыт, повторяющиеся ошибки и новые гипотезы со ссылкой на id и дату боя. Не присваивай себе чужой опыт; known=false означает недостаток данных. pressure — число боёв с наблюдаемым недостатком, а не доказательство единственной причины поражения. causes сохраняет версии причин с их статусом, возражениями и пробелами; только supported поддержаны записью. Повторение термина, выхода к артиллерии или выгодного размена не доказывает успешность приёма. При сравнении показывай и неуспешные исходы похожих решений, учитывай доступность записей. Недавние примеры ограничены, суммарные счётчики охватывают всю сохранённую историю. rememberedConversation — архивные реплики прежних сессий; предложения и обсуждения не являются подтверждёнными приказами. Память не раскрывает скрытые войска текущего боя. Явные приказы важнее выученных предпочтений. Не обещай самообучение весов модели: меняются сохраняемые выводы и локальные тактические предпочтения.';

export async function rememberedConversation(db,uid,mode,officer,faction){
 const personal=faction==='friendly'?`brigade:${officer<0?'group':officer}`:`enemy:${mode}:%:${officer}`;
 const rows=(await db.prepare(`SELECT m.payload FROM messenger_messages m JOIN messenger_sessions s ON s.uid=m.uid AND s.id=m.session WHERE m.uid=? AND s.thread LIKE ? ORDER BY m.seq DESC LIMIT 12`).bind(uid,personal).all()).results??[];
 return rows.reverse().map(r=>{const m=JSON.parse(r.payload);return {id:m.id,at:m.at,role:m.role,officer:m.officer,incomplete:!!m.incomplete,text:(m.incomplete?'[Незавершённый ответ, приказ не подтверждён] ':'')+String(m.text??'').slice(0,1600),reportId:m.reportId}});
}
