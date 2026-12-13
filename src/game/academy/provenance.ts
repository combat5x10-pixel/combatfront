import {ACADEMY_RULES,academyTuning,tuningFingerprint,tacticalContextFingerprint,trainingCommanderTuning,type AcademyOperational,type CommanderId,type LessonKind} from './domain'
import type {EnemyProfile,EnemyTuning} from '../../core/enemy-ai'
import type {TrainingDifficulty} from '../../core/training'
import type {BattleRecord,ReplayRecording} from '../../types'
import {normalizeBehaviorProvenance,normalizeCareerSkillChecks} from '../../../shared/academy-provenance.mjs'

/** Captured where the controller receives its policy, never reconstructed from
 * today's Academy when an old replay is opened. It proves use, not improvement. */
export interface BehaviorProvenance {
 revision:1;commander:CommanderId;version:number;at:number;rulesVersion:string;
 difficulty:TrainingDifficulty;trainedDifficulty:TrainingDifficulty;baselineFingerprint:string;
 policyFingerprint:string;tacticalFingerprint?:string;executionFingerprint?:string;lessonIds:string[];projected:boolean;mixed?:boolean
}
export interface CareerSkillCheck {kind:LessonKind;eligible:true;recurrence:boolean;evidenceIds:string[];reason:string}

export function behaviorProvenance(base:EnemyTuning,actual:EnemyTuning,academy:AcademyOperational|undefined,commander:CommanderId,difficulty:TrainingDifficulty,context:{mode?:'battalion'|'brigade';mapId?:string;defenseRules?:0|1|2}={}):BehaviorProvenance|undefined {
 if(academy?.rulesVersion!==ACADEMY_RULES)return
 const direct=academy.profiles[commander]?.[difficulty],version=direct??(difficulty!=='exam'?academy.profiles[commander]?.exam:undefined)
 if(!version||version.revokedAt||version.applicable===false||version.rulesVersion!==ACADEMY_RULES||version.verification.rulesVersion!==ACADEMY_RULES||(context.defenseRules??2)===2&&version.verification.defenseRules!==2||!version.verification.accepted)return
 if(version.tacticalFingerprint!==undefined&&version.tacticalFingerprint!==tacticalContextFingerprint(academy.tacticalPlans,commander))return
 const {tacticalPlans:_basePlans,...numericBase}=base
 const {tacticalPlans:_learnedPlans,...learned}=academyTuning(numericBase,academy,commander,difficulty,context.defenseRules??2)
 const mode=context.mode??'brigade',plans=academy.tacticalPlans?.filter(p=>p.commander===commander&&p.mode===mode&&p.status==='assigned')
 if(!context.mapId&&plans?.some(p=>p.mapId!=='any'))return
 const plan=plans?.find(p=>p.mapId===context.mapId)??plans?.find(p=>p.mapId==='any')
 const expected={...learned,...plan?.settings,...(plans?.length?{tacticalPlans:plans}:{})},execution=tuningFingerprint(actual)
 // If an explicit setting overrides any part of the learned policy, it is not
 // an observation of the complete verified version. Preserve the user's order.
 if(execution!==tuningFingerprint(expected)||tuningFingerprint(learned)===tuningFingerprint(numericBase))return
 if(Object.entries(version.patch).some(([key,value])=>typeof value==='number'&&(expected as any)[key]!==(learned as EnemyTuning)[key as keyof EnemyTuning]))return
 // The canonical learned policy remains comparable with the accepted version.
 // Mode/map execution and the frozen tactical context are separate exact facts.
 return {revision:1,commander,version:version.version,at:version.at,rulesVersion:version.rulesVersion,difficulty,trainedDifficulty:direct?difficulty:'exam',baselineFingerprint:version.baseline,policyFingerprint:tuningFingerprint(learned),...(version.tacticalFingerprint!==undefined?{tacticalFingerprint:version.tacticalFingerprint}:{}),executionFingerprint:execution,lessonIds:[...version.lessonIds],projected:!direct}
}
export function trainingBehaviorProvenance(profile:EnemyProfile,difficulty:TrainingDifficulty,commander:CommanderId,actual:EnemyTuning,mapId?:string){
 const withoutPolicy={...profile,academy:profile.academy?{...profile.academy,profiles:{}}:undefined}
 const plans=actual.tacticalPlans?.filter(p=>p.mode==='battalion'),plan=plans?.find(p=>p.mapId===mapId)??plans?.find(p=>p.mapId==='any')
 return behaviorProvenance(trainingCommanderTuning(withoutPolicy,difficulty,commander),{...actual,...plan?.settings,...(plans?.length?{tacticalPlans:plans}:{})},profile.academy,commander,difficulty,{mode:'battalion',mapId})
}

/** A controller may receive updated player orders during a brigade battle. A
 * partial interval cannot be presented later as a complete policy trial. */
export function mergeBehaviorProvenance(previous:BehaviorProvenance|undefined,next:BehaviorProvenance|undefined):BehaviorProvenance|undefined {
 if(!previous)return next
 if(!next||previous.policyFingerprint!==next.policyFingerprint||previous.tacticalFingerprint!==next.tacticalFingerprint||previous.executionFingerprint!==next.executionFingerprint||previous.version!==next.version||previous.rulesVersion!==next.rulesVersion||previous.baselineFingerprint!==next.baselineFingerprint)return {...previous,mixed:true}
 return previous
}

export function battalionBehaviorEvidence(record:BattleRecord,recording:ReplayRecording|null){
 const behaviorProvenance:Record<string,BehaviorProvenance>={},skillChecks:Record<string,CareerSkillCheck[]>={}
 const proof=normalizeBehaviorProvenance(record.behaviorProvenance??recording?.behaviorProvenance)
 if(!proof||proof.commander!==record.academyCommanderId)return {behaviorProvenance,skillChecks}
 behaviorProvenance[proof.commander]=proof
 // A recovered fragment can show a fact but cannot prove preservation through
 // the whole exercise. Do not manufacture a successful observation from it.
 if(!recording?.authoritative||recording.recoveredFromSeconds!==undefined||!['captured','destroyed','simultaneous','exhausted'].includes(record.reason)||recording.frames[0]?.seconds>.1||(recording.frames.at(-1)?.seconds??0)<record.durationSeconds-.2)return {behaviorProvenance,skillChecks}
 skillChecks[proof.commander]=normalizeCareerSkillChecks(record.academySkillChecks??recording.academySkillChecks)
 const side=record.side==='blue'?'red':'blue',hits:string[]=[]
 let previous:number|undefined
 for(const frame of recording.frames){const gun=frame.artillery.find(a=>a.side===side);if(!gun)continue;if(previous!==undefined&&gun.hp<previous)hits.push(`frame:${frame.tick}`);previous=gun.hp}
 const final=recording.frames.at(-1)?.artillery.find(a=>a.side===side)
 if(!hits.length||!final)return {behaviorProvenance,skillChecks}
 skillChecks[proof.commander].push({kind:'rear',eligible:true,recurrence:final.hp<=0,evidenceIds:hits.slice(-8),reason:final.hp<=0?'В записи есть повреждение и последующая потеря орудия; обстоятельства требуют разбора.':'Орудие перенесло зафиксированный обстрел и сохранилось до завершения боя. Это наблюдение результата, не доказательство единственной причины.'})
 return {behaviorProvenance,skillChecks}
}
