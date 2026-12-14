import {aiInvestigation,aiStrengthTimeline,boundedAIContext} from './ai-context.mjs';
import {doctrineReviewContext} from './doctrine-library.mjs';

const bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;
const list=value=>Array.isArray(value)?value:[];
const note='Передана ограниченная выборка из сохранённых материалов. Полный отчёт остаётся в архиве. omitted и omittedFields обозначают пропуски, а не отсутствие событий; уже переданные материалы не нужно запрашивать у игрока повторно.';
const without=(value,keys)=>value&&Object.fromEntries(Object.entries(value).filter(([key])=>!keys.includes(key)));

/** A brigade report is a tree, not a single list. Give its causal evidence,
 * total troop curve and review subjects separate UTF-8 budgets before sampling
 * the remaining tree. Never sample the compact curve or linked hypotheses again. */
export function institutionReportEvidence(report){
 if(!report||typeof report!=='object')return report;
 if(report.institutionEvidenceRevision===1&&bytes(report)<=32000)return report;
 const identity=boundedAIContext(Object.fromEntries(['id','reportSource','title','side','count','battleMode','finishedAt','durationSeconds','outcome','conclusion','termination','live','casualties','reserve','inTransit','recordingNote'].filter(key=>report[key]!==undefined).map(key=>[key,report[key]])),4200);
 const investigation=report.brigadeInvestigation??report.tactical?.investigation;
 const causalAnalysis=aiInvestigation(investigation,{maxBytes:6000});
 const strengthTimeline=aiStrengthTimeline(report.strengthTimeline,7500);
 // Four-phase review text of a battalion battle (absent on older reports).
 const phases=report.tactical?.phases,battlePhases=phases?.revision===1&&phases.text&&bytes(phases.text)<=6000?{revision:1,text:phases.text}:null;
 const doctrine=doctrineReviewContext(report.tactical?.doctrine),doctrineReview=doctrine&&bytes(doctrine)<=9000?doctrine:null;
 const reviewSubjects=[...list(report.reviewSubjects??report.tactical?.reviewSubjects)].sort((a,b)=>Number(b?.kind==='artillery_loss')-Number(a?.kind==='artillery_loss'));
 const subjects=boundedAIContext({reviewSubjects,reviewSubjectsRevision:report.reviewSubjectsRevision??report.tactical?.reviewSubjectsRevision},6000);
 // All districts retain exact outcomes even when bulky event trees are sampled.
 const sectors=list(report.sectors).slice(0,9).map(value=>Object.fromEntries(['sector','live','casualties','received','commands','artilleryLost'].filter(key=>typeof value?.[key]==='number'||typeof value?.[key]==='boolean').map(key=>[key,value[key]])));
 const fixed={...identity,...subjects,...(sectors.length?{sectors}:{}),...(battlePhases?{battlePhases}:{}),...(doctrineReview?{doctrineReview}:{}),...(causalAnalysis?{causalAnalysis}:{}),...(strengthTimeline?{strengthTimeline}:{}),institutionEvidenceRevision:1,evidenceNote:note};
 const strip=value=>without(value,['investigation','brigadeInvestigation','reviewSubjects','strengthTimeline','terrain','phases','doctrine']);
 const general={...without(report,['terrain','strengthTimeline','brigadeInvestigation','reviewSubjects','tactical','enemyTactical','enemyDebrief']),
  ...(report.tactical?{tactical:strip(report.tactical)}:{}),...(report.enemyTactical?{enemyTactical:strip(report.enemyTactical)}:{}),...(report.enemyDebrief?{enemyDebrief:strip(report.enemyDebrief)}:{})};
 const result={...boundedAIContext(general,Math.max(2400,32000-bytes(fixed)-100)),...fixed};
 return bytes(result)<=32000?result:{...fixed,omittedDetails:true};
}

/** Explanations and the case result have priority over bulk event descriptions.
 * A reconstructed commander account is explicitly distinct from testimony. */
export function institutionCaseEvidence(value){
 const explanations=list(value.explanations),selected=explanations.slice(-8);
 const fixed=boundedAIContext({id:value.id,battleId:value.battleId,status:value.status,title:value.title,summary:value.summary,
  commanderAccount:value.commanderAccount,resolution:value.resolution,correctiveTasks:value.correctiveTasks,
  explanations:selected,omittedExplanations:explanations.length-selected.length},8500);
 fixed.omittedExplanations=explanations.length-list(fixed.explanations).filter(item=>item?.id).length;
 const details=boundedAIContext(without(value,['explanations','commanderAccount','resolution','correctiveTasks']),Math.max(2400,15000-bytes(fixed)-100));
 const result={...details,...fixed,evidenceNote:note};
 return bytes(result)<=15000?result:{...fixed,omittedDetails:true,evidenceNote:note};
}

/** Reserve room for institution state as well as at most four 32 KB reports,
 * or one attached report alongside six 15 KB cases. History and schema remain below
 * the router's 220 KB request guard even with Cyrillic text. */
export function institutionContext(context={}){
 const all=list(context.reports),legacyCases=all.length>0&&all.every(value=>value?.battleId&&Array.isArray(value.explanations));
 const allCases=list(context.cases),cases=allCases.slice(0,6).map(institutionCaseEvidence);
 const selected=all.slice(0,legacyCases?(cases.length?0:6):cases.length?1:4),reports=selected.map(value=>legacyCases?institutionCaseEvidence(value):institutionReportEvidence(value));
 // Preserve the player's current work and the evidence-backed sparring choice
 // ahead of bulky historical versions. A large profile must not turn a known
 // programme into "I have no information" in the character's response.
 const priorityKeys=['playerAttempts','institutionState','selectedCommander','difficulty','attachedReportId','programs','recommendation','commanderCareer'];
 const compact=context.institutionState?{...context,institutionState:without(context.institutionState,['storageDiagnostics','trainingDiagnostics'])}:context;context=compact;
 const curriculum=list(context.curriculum).map(({definitions,common,...s})=>s);
 const priority=boundedAIContext(Object.fromEntries(priorityKeys.filter(key=>context[key]!==undefined).map(key=>[key,context[key]])),14000);
 const rest=boundedAIContext(without(context,['curriculum','reports','cases',...priorityKeys]),Math.max(2400,23800-bytes(priority)));
 const state={...rest,...priority};
 return {...state,...(curriculum.length?{curriculum}:{}),reports,omittedReports:all.length-reports.length,...(allCases.length?{cases,omittedCases:allCases.length-cases.length}:{}),evidenceNote:note};
}
