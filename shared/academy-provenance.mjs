// Validation preserves the version actually recorded, including historic rules.
// It never grants current eligibility to an old profile.
export function normalizeBehaviorProvenance(value) {
 if(!value||typeof value!=='object'||Array.isArray(value)||value.revision!==1||!/^(friendly|enemy):[0-8]$/.test(value.commander??''))return undefined;
 if(!Number.isSafeInteger(value.version)||value.version<1||!Number.isFinite(value.at)||value.at<0)return undefined;
 if(!['basic','tactical','adaptive','exam'].includes(value.difficulty)||!['basic','tactical','adaptive','exam'].includes(value.trainedDifficulty)||typeof value.projected!=='boolean')return undefined;
 if(!['rulesVersion','baselineFingerprint','policyFingerprint'].every(k=>typeof value[k]==='string'&&value[k].length>0&&value[k].length<=4096))return undefined;
 if(!['tacticalFingerprint','executionFingerprint'].every(k=>value[k]===undefined||typeof value[k]==='string'&&value[k].length>0&&value[k].length<=4096))return undefined;
 if(!Array.isArray(value.lessonIds)||value.lessonIds.length>200||!value.lessonIds.every(id=>typeof id==='string'&&id.length>0&&id.length<=240))return undefined;
 return {revision:1,commander:value.commander,version:value.version,at:value.at,rulesVersion:value.rulesVersion,difficulty:value.difficulty,trainedDifficulty:value.trainedDifficulty,baselineFingerprint:value.baselineFingerprint,policyFingerprint:value.policyFingerprint,...(value.tacticalFingerprint!==undefined?{tacticalFingerprint:value.tacticalFingerprint}:{}),...(value.executionFingerprint!==undefined?{executionFingerprint:value.executionFingerprint}:{}),lessonIds:[...new Set(value.lessonIds)],projected:value.projected,...(value.mixed===true?{mixed:true}:{})};
}
export function normalizeCareerSkillChecks(value){
 if(!Array.isArray(value))return [];
 return value.slice(0,12).filter(c=>c&&(['rear','flank','concentration','recon'].includes(c.kind)||/^skill-(?:0[1-9]|[1-4][0-9]|5[0-3])$/.test(c.kind))&&c.eligible===true&&typeof c.recurrence==='boolean'&&Array.isArray(c.evidenceIds)&&c.evidenceIds.length>0&&c.evidenceIds.length<=12&&c.evidenceIds.every(id=>typeof id==='string'&&id.length>0&&id.length<=240)&&typeof c.reason==='string').map(c=>({kind:c.kind,eligible:true,recurrence:c.recurrence,evidenceIds:[...c.evidenceIds],reason:c.reason.slice(0,600)}));
}
