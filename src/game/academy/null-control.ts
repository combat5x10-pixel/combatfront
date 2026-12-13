import type {EnemyTuning} from '../../core/enemy-ai'
import {tuningFingerprint,type CommanderId,type LessonKind,type Verification,type VerificationCheck} from './domain'

/** Daily regression test of admission itself: a patch that changes nothing must
 * be rejected. An accepted no-op means admission accepts noise: learning pauses. */
export const NULL_CONTROL_RETENTION_MS=30*86400000
export const NULL_CONTROL_INTERVAL_MS=86400000
export interface NullControlRun {id:string;day:number;startedAt:number;finishedAt?:number;commander:CommanderId;kind:LessonKind;patch:Record<string,never>;status:'running'|'passed'|'failed'|'error';accepted?:boolean;reason?:string;elo?:Verification['elo'];checks?:VerificationCheck[]}
export interface NullControlState {runs:NullControlRun[];paused?:{at:number;runId:string;reason:string}}
export const NULL_PATCH:Record<string,never>={}
/** The no-op candidate: identical policy fingerprint to its base by construction. */
export function nullCandidate(base:EnemyTuning):EnemyTuning{const candidate={...base,...NULL_PATCH};if(tuningFingerprint(candidate)!==tuningFingerprint(base))throw new Error('Пустышка изменила отпечаток настройки');return candidate}
export const nullControlDay=(now:number)=>Math.floor(now/NULL_CONTROL_INTERVAL_MS)
export function pruneNullControl(state:NullControlState,now:number):NullControlState{return {...state,runs:state.runs.filter(r=>r.status==='running'||now-(r.finishedAt??r.startedAt)<=NULL_CONTROL_RETENTION_MS)}}
export function nullControlDue(state:NullControlState|undefined,now:number):boolean{return !state?.runs.some(r=>r.status==='running'||r.day===nullControlDay(now))}
export function startNullControl(state:NullControlState|undefined,now:number,commander:CommanderId,kind:LessonKind):{state:NullControlState;run:NullControlRun}{
 const run:NullControlRun={id:`null-control:${nullControlDay(now)}:${commander}:${kind}`,day:nullControlDay(now),startedAt:now,commander,kind,patch:NULL_PATCH,status:'running'}
 return {state:pruneNullControl({...state,runs:[...(state?.runs??[]),run]},now),run}
}
/** Expected verdict: rejection. Acceptance marks the job failed and pauses learning. */
export function settleNullControl(state:NullControlState,runId:string,verification:Verification|undefined,now:number,error?:string):NullControlState{
 const next=structuredClone(state),run=next.runs.find(r=>r.id===runId)
 if(!run||run.status!=='running')return next
 run.finishedAt=now
 if(!verification){run.status='error';run.reason=(error??'Контроль не завершён').slice(0,200);return pruneNullControl(next,now)}
 run.accepted=verification.accepted;run.reason=verification.reason;run.checks=verification.checks;if(verification.elo)run.elo=verification.elo
 if(verification.accepted){run.status='failed';next.paused={at:now,runId,reason:'Пустышка принята: приёмка сломана. Обучение остановлено до разбора.'}}
 else run.status='passed'
 return pruneNullControl(next,now)
}
export const learningPaused=(state:{nullControl?:NullControlState}|undefined)=>!!state?.nullControl?.paused
