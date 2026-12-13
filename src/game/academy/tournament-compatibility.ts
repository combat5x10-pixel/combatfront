import {ENEMY_FIELDS,type EnemyNumericField,type EnemyTuning} from '../../core/enemy-ai'
import {ACADEMY_RULES,tuningFingerprintMatches} from './domain'
import {validateTactic} from '../tactics/domain'
import {tacticalContentHash} from '../tactics/fingerprint'
import type {AcademyTournament,TournamentBoutCheckpoint,TournamentParticipantId} from './benchmarks'

/** These exact releases permit resuming plain-controller engine state. Completed
 * results retain their original rules. The continuation certificate records the
 * controller update without backdating it; previous lesson proofs never become current. */
export const PREVIOUS_ACADEMY_COMBAT_RULES='rules:12:terrain:2:logistics:1:artillery:1:academy:6:policy:5'
export const PREVIOUS_ACADEMY_LEARNING_RULES='rules:12:terrain:2:logistics:1:artillery:1:academy:7:policy:6'
export const PREVIOUS_UNLIMITED_RULES='rules:12:terrain:2:logistics:1:artillery:1:academy:8:policy:7'
export const PREVIOUS_FINITE_RESERVE_RULES='rules:12:terrain:2:logistics:1:artillery:1:academy:9:policy:8'
export const PREVIOUS_SCOUTING_RULES='rules:12:terrain:2:logistics:1:artillery:1:academy:10:policy:9'
export const PREVIOUS_TACTICAL_RULES='rules:12:terrain:2:logistics:1:artillery:1:academy:11:policy:10'
/** Before conditional branch settings, Elo admission and three map tiers. */
export const PREVIOUS_SCALAR_ADMISSION_RULES='rules:12:terrain:2:logistics:1:artillery:1:academy:11:policy:11'
const COMPATIBLE_COMBAT_RULES='rules:12:terrain:2:logistics:1:artillery:1:academy:12:policy:12'
const PARTICIPANTS=[...Array.from({length:9},(_,i)=>`friendly:${i}`),...Array.from({length:9},(_,i)=>`enemy:${i}`),'brigadier-ai','player'] as TournamentParticipantId[]
export interface TournamentContinuation {
 fingerprintEncoding?:'sha256-v1'
 frozenLearnedResults?:true
 fromRulesVersion:string;toRulesVersion:string;completed:number
 policyFingerprints:Record<TournamentParticipantId,string>
 resultPolicyFingerprints?:Array<[string,string]>
}
export const previousPlainCombatRules=(rules:string)=>[PREVIOUS_ACADEMY_COMBAT_RULES,PREVIOUS_ACADEMY_LEARNING_RULES,PREVIOUS_UNLIMITED_RULES,PREVIOUS_FINITE_RESERVE_RULES,PREVIOUS_SCOUTING_RULES,PREVIOUS_TACTICAL_RULES,PREVIOUS_SCALAR_ADMISSION_RULES].includes(rules)&&ACADEMY_RULES===COMPATIBLE_COMBAT_RULES
const exactTransition=(from:string,to:string)=>{const order=[PREVIOUS_ACADEMY_COMBAT_RULES,PREVIOUS_ACADEMY_LEARNING_RULES,PREVIOUS_UNLIMITED_RULES,PREVIOUS_FINITE_RESERVE_RULES,PREVIOUS_SCOUTING_RULES,PREVIOUS_TACTICAL_RULES,PREVIOUS_SCALAR_ADMISSION_RULES,COMPATIBLE_COMBAT_RULES];return order.indexOf(from)>=0&&order.indexOf(to)>order.indexOf(from)}
/** Releases whose completed matches may carry frozen learned-policy results. */
const LEARNED_RESULT_SOURCES=[PREVIOUS_TACTICAL_RULES,PREVIOUS_SCALAR_ADMISSION_RULES]
const learnedTransition=(from:string,to:string)=>LEARNED_RESULT_SOURCES.includes(from)&&exactTransition(from,to)
const plainPolicy=(policy:EnemyTuning|undefined)=>!!policy&&(!policy.academySkills||Object.keys(policy.academySkills).length===0)&&validFrozenTactics(policy.tacticalPlans)
 &&Object.entries(ENEMY_FIELDS).every(([key,range])=>Number.isFinite(policy[key as EnemyNumericField])&&policy[key as EnemyNumericField]>=range.min&&policy[key as EnemyNumericField]<=range.max)
function validFrozenTactics(plans:unknown):boolean{
 if(plans===undefined)return true
 if(!Array.isArray(plans))return false
 try{for(const plan of plans)validateTactic(plan);return true}catch{return false}
}
function plainFingerprint(value:unknown):value is string{
 if(typeof value!=='string')return false
 const numeric=value.endsWith('|skills:[]')?value.slice(0,-10):value,keys=Object.keys(ENEMY_FIELDS).sort(),parts=numeric.split('|'),prefix=parts.slice(0,keys.length)
 if(prefix.length!==keys.length||!prefix.every((part,index)=>{const [key,raw,...extra]=part.split(':'),range=ENEMY_FIELDS[key as EnemyNumericField],n=Number(raw);return !extra.length&&key===keys[index]&&raw!==''&&!!range&&Number.isFinite(n)&&n>=range.min&&n<=range.max}))return false
 const tail=numeric.slice(prefix.join('|').length)
 if(!tail)return true
 if(/^\|tactics-sha256:[0-9a-f]{64}$/.test(tail))return true
 if(!tail.startsWith('|tactics:'))return false
 try{return validFrozenTactics(JSON.parse(tail.slice(9)))}catch{return false}
}
/** A completed match may legitimately have used a learned skill after the
 * previously certified prefix. This recognizes its exact saved identity; it
 * neither accepts that lesson under current rules nor rewrites its result. */
function learnedResultFingerprint(value:unknown):value is string{
 if(plainFingerprint(value))return true
 if(typeof value!=='string')return false
 const split=value.lastIndexOf('|skills:')
 if(split<0||!plainFingerprint(value.slice(0,split)))return false
 try{
  const skills=JSON.parse(value.slice(split+8)),seen=new Set<string>()
  return Array.isArray(skills)&&skills.length>0&&skills.length<=53&&skills.every((entry:unknown)=>{
   if(!Array.isArray(entry)||entry.length!==2||typeof entry[0]!=='string'||!/^skill-(?:0[1-9]|[1-4][0-9]|5[0-3])$/.test(entry[0])||![1,2,3].includes(entry[1])||seen.has(entry[0]))return false
   seen.add(entry[0]);return true
  })
 }catch{return false}
}
/** Small validated identities for server-owned archive summaries. Full original
 * policy bytes remain in the SHA-addressed immutable bout and are checked when
 * the proof is opened. This projection never supplies an executable policy. */
export function tournamentEvidencePolicy(value:unknown){
 return {sha256:typeof value==='string'?certificateDigest(value):'',kind:plainFingerprint(value)?'plain' as const:learnedResultFingerprint(value)?'learned' as const:'invalid' as const}
}
/** A legacy checkpoint retains its original stamp and hash; normal validation
 * still checks the whole game, both frozen policies and both bot memories. */
export function tournamentCheckpointRulesCompatible(checkpoint:TournamentBoutCheckpoint):boolean{
 return checkpoint.rulesVersion===ACADEMY_RULES||previousPlainCombatRules(checkpoint.rulesVersion)&&(['blue','red'] as const).every(side=>plainPolicy(checkpoint.policies?.[side])&&plainPolicy(checkpoint.bots?.[side]?.tuning))
}
export function legacyTournamentContinuation(run:AcademyTournament):TournamentContinuation|undefined{
 const from=continuationTarget(run)
 if(!from||!previousPlainCombatRules(from)||!previousPlainCombatRules(run.rulesVersion)||run.suiteVersion!==4||run.difficulty!=='exam'||run.matchRules!=='objective-v1'||run.horizonSeconds!==0||run.errors||run.completed!==run.results.length||!run.policies||!run.policyFingerprints)return
 if(PARTICIPANTS.some(id=>!plainPolicy(run.policies![id])||!tuningFingerprintMatches(run.policies![id],run.policyFingerprints![id])))return
 // Each fingerprint contains the complete numeric policy. Keep the actual
 // per-match values when an owner changed plain settings between old matches.
 const resultPolicyFingerprints=run.results.map(bout=>[bout.policyFingerprints?.[bout.fixture.blue],bout.policyFingerprints?.[bout.fixture.red]])
 const allowLearnedResults=LEARNED_RESULT_SOURCES.includes(from)
 if(resultPolicyFingerprints.some(pair=>!pair.every(allowLearnedResults?learnedResultFingerprint:plainFingerprint)))return
 const encode=(value:string)=>allowLearnedResults?certificateDigest(value):value
 const continuation: TournamentContinuation={...(allowLearnedResults?{frozenLearnedResults:true as const,fingerprintEncoding:'sha256-v1' as const}:{}),fromRulesVersion:from,toRulesVersion:ACADEMY_RULES,completed:run.completed,policyFingerprints:Object.fromEntries(Object.entries(run.policyFingerprints).map(([id,fp])=>[id,encode(fp)])) as Record<TournamentParticipantId,string>,resultPolicyFingerprints:resultPolicyFingerprints.map(pair=>pair.map(value=>encode(value!))) as Array<[string,string]>}
 if(!prefixMatches(run,continuation))return
 if(run.checkpoint&&(!tournamentCheckpointRulesCompatible(run.checkpoint)||(['blue','red'] as const).some(side=>encode(run.checkpoint!.policyFingerprints[side])!==continuation.policyFingerprints[run.checkpoint!.fixture[side]])))return
 return continuation
}
const certificateDigest=(fingerprint:string)=>'sha256:'+tacticalContentHash(fingerprint)
const digestValue=(value:unknown):value is string=>typeof value==='string'&&/^sha256:[0-9a-f]{64}$/.test(value)
function prefixMatches(run:AcademyTournament,continuation:TournamentContinuation):boolean{
 const latestTransition=learnedTransition(continuation.fromRulesVersion,continuation.toRulesVersion)
 const fingerprint=continuation.frozenLearnedResults&&latestTransition?learnedResultFingerprint:plainFingerprint
 if(continuation.frozenLearnedResults&&fingerprint===plainFingerprint)return false
 const compact=continuation.fingerprintEncoding==='sha256-v1'
 if(continuation.fingerprintEncoding!==undefined&&(!compact||!latestTransition))return false
 const storedFingerprint=compact?digestValue:fingerprint
 const storedPolicy=compact?digestValue:plainFingerprint
 return Number.isSafeInteger(continuation.completed)&&continuation.completed>=0&&continuation.completed<=run.completed&&continuation.completed<=run.results.length
  &&!!continuation.policyFingerprints&&Object.keys(continuation.policyFingerprints).length===PARTICIPANTS.length&&PARTICIPANTS.every(id=>storedPolicy(continuation.policyFingerprints[id]))
  &&(!continuation.resultPolicyFingerprints||continuation.resultPolicyFingerprints.length===continuation.completed&&continuation.resultPolicyFingerprints.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(storedFingerprint)))
  &&run.results.slice(0,continuation.completed).every((bout,index)=>bout.fixture?.index===index&&(['blue','red'] as const).every((side,sideIndex)=>{
   const id=bout.fixture[side],raw=bout.policyFingerprints?.[id]
   const projected=bout.evidencePolicies?.revision===1?bout.evidencePolicies[side]:undefined,expected=continuation.resultPolicyFingerprints?.[index]?.[sideIndex]??continuation.policyFingerprints[id]
   if(raw===undefined&&/^tournament-bout:[0-9a-f]{64}$/.test(bout.evidenceRef??'')&&projected&&digestValue(projected.sha256))return PARTICIPANTS.includes(id)&&(projected.kind==='plain'||fingerprint===learnedResultFingerprint&&projected.kind==='learned')&&projected.sha256===(compact?expected:certificateDigest(expected))
   return PARTICIPANTS.includes(id)&&fingerprint(raw)&&(compact?certificateDigest(raw):raw)===(continuation.resultPolicyFingerprints?.[index]?.[sideIndex]??continuation.policyFingerprints[id])
  }))
}
function continuationTarget(run:AcademyTournament):string|undefined{
 let rules=run.rulesVersion,completed=0
 if(!run.combatContinuation&&run.combatContinuationExtensions?.length)return
 for(const continuation of [run.combatContinuation,...run.combatContinuationExtensions??[]].filter((proof):proof is TournamentContinuation=>!!proof)){
  if(continuation.fromRulesVersion!==rules||!exactTransition(rules,continuation.toRulesVersion)||continuation.completed<completed||!prefixMatches(run,continuation))return
  rules=continuation.toRulesVersion;completed=continuation.completed
 }
 return rules
}
/** The certificate describes only the old prefix. Later matches may use newly
 * verified current policies without invalidating that original evidence. */
export function tournamentRulesCompatible(run:AcademyTournament):boolean{
 if(run.rulesVersion===ACADEMY_RULES)return true
 return previousPlainCombatRules(run.rulesVersion)&&run.completed===run.results.length&&run.suiteVersion===4&&run.difficulty==='exam'&&run.matchRules==='objective-v1'&&run.horizonSeconds===0&&!!run.combatContinuation&&continuationTarget(run)===ACADEMY_RULES
}
export function preferredTournament(runs:AcademyTournament[]|undefined):AcademyTournament|undefined{
 const newest=[...runs??[]].reverse()
 return newest.find(run=>['queued','running'].includes(run.status)&&tournamentRulesCompatible(run))
  ??newest.find(run=>!['failed','archived'].includes(run.status)&&tournamentRulesCompatible(run))??newest[0]
}

/** Bounded owner diagnostics: policy values and replay payloads stay in storage. */
export function tournamentCompatibilityDiagnostics(run:AcademyTournament){
 const chain=[run.combatContinuation,...run.combatContinuationExtensions??[]].filter((c):c is TournamentContinuation=>!!c)
 const policies=PARTICIPANTS.flatMap(id=>{const policy=run.policies?.[id],fp=run.policyFingerprints?.[id];if(plainPolicy(policy)&&tuningFingerprintMatches(policy!,fp))return [];return [{id,present:!!policy,skills:Object.keys(policy?.academySkills??{}),tactics:policy?.tacticalPlans?.length??0,tacticsValid:validFrozenTactics(policy?.tacticalPlans),numericInvalid:policy?Object.entries(ENEMY_FIELDS).filter(([key,range])=>!Number.isFinite(policy[key as EnemyNumericField])||policy[key as EnemyNumericField]<range.min||policy[key as EnemyNumericField]>range.max).map(([key])=>key):[],fingerprintMatches:!!policy&&tuningFingerprintMatches(policy,fp),fingerprintLength:fp?.length??0,fingerprintTail:fp?.slice(-100)??null}]})
 const resultFingerprint=LEARNED_RESULT_SOURCES.includes(continuationTarget(run)??'')||chain.some(c=>c.frozenLearnedResults&&learnedTransition(c.fromRulesVersion,c.toRulesVersion))?learnedResultFingerprint:plainFingerprint
 const invalidResults=run.results.flatMap((bout,index)=>(['blue','red'] as const).filter(side=>!resultFingerprint(bout.policyFingerprints?.[bout.fixture[side]])).map(side=>({index,side,hasFingerprint:typeof bout.policyFingerprints?.[bout.fixture[side]]==='string',hasSkills:bout.policyFingerprints?.[bout.fixture[side]]?.includes('|skills:')??false,hasTactics:bout.policyFingerprints?.[bout.fixture[side]]?.includes('|tactics')??false,length:bout.policyFingerprints?.[bout.fixture[side]]?.length??0,tail:bout.policyFingerprints?.[bout.fixture[side]]?.slice(-100)??null})))
 const from=continuationTarget(run),cp=run.checkpoint
 const checkpoint=cp?{rulesVersion:cp.rulesVersion,compatible:tournamentCheckpointRulesCompatible(cp),fixtureIndex:cp.fixture.index,ticks:cp.ticks,policies:(['blue','red'] as const).map(side=>({side,skills:Object.keys(cp.policies?.[side]?.academySkills??{}),tactics:cp.policies?.[side]?.tacticalPlans?.length??0,fingerprintMatches:!!cp.policies?.[side]&&tuningFingerprintMatches(cp.policies[side],cp.policyFingerprints?.[side]),matchesSeason:cp.policyFingerprints?.[side]===run.policyFingerprints?.[cp.fixture[side]]}))}:null
 let reason='compatible'
 if(!tournamentRulesCompatible(run)){
  if(!from)reason='invalid_continuation_chain'
  else if(!previousPlainCombatRules(run.rulesVersion)||!previousPlainCombatRules(from))reason='unsupported_rules_transition'
  else if(run.suiteVersion!==4||run.difficulty!=='exam'||run.matchRules!=='objective-v1'||run.horizonSeconds!==0||run.errors||run.completed!==run.results.length)reason='incompatible_season_header'
  else if(!run.policies||!run.policyFingerprints)reason='missing_frozen_policies'
  else if(policies.length)reason='incompatible_frozen_policy'
  else if(invalidResults.length)reason='incompatible_result_fingerprint'
  else if(cp&&(!checkpoint?.compatible||checkpoint.policies.some(p=>!p.matchesSeason)))reason='incompatible_checkpoint_policy'
  else reason='ready_to_validate_evidence'
 }
 return {reason,currentRules:ACADEMY_RULES,fromRules:run.rulesVersion,target:from??null,previousSupported:previousPlainCombatRules(run.rulesVersion),completed:run.completed,resultCount:run.results.length,total:run.total,suiteVersion:run.suiteVersion,difficulty:run.difficulty,matchRules:run.matchRules,horizonSeconds:run.horizonSeconds,errors:run.errors??0,policyIssues:policies.slice(0,20),invalidResults:invalidResults.slice(0,6),invalidResultCount:invalidResults.length,checkpoint,certificates:chain.map(c=>({from:c.fromRulesVersion,to:c.toRulesVersion,completed:c.completed,prefixValid:prefixMatches(run,c)}))}
}
