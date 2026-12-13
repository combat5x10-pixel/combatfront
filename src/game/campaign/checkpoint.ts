import type { ReplayDraft } from '../replayStore'
import type { CampaignAttempt } from './progress'
import { isCompanyMission } from './company'
import { validScenario, validScenarioSnapshot, type ScenarioRuntime } from './scenarios'

export const companyCheckpointKey=(uid:string,mission:string)=>`combat_company_checkpoint:${uid}:${mission}`
export function companyCheckpointRuntime(value:unknown,attempt:Pick<CampaignAttempt,'id'|'mission'|'seed'>):ScenarioRuntime|null {
 const d=value as ReplayDraft|null
 const context=d?.botCtx as {campaign?:unknown;checkpointAttempt?:string}|undefined
 if(!isCompanyMission(attempt.mission)||!d||d.revision!==2||!Array.isArray(d.frames)||!Array.isArray(d.events)
  ||!Number.isFinite(d.savedAt)||context?.checkpointAttempt!==attempt.id)return null
 const r=context.campaign
 if(!validScenario(r,attempt.mission,attempt.seed)||!validScenarioSnapshot(r,attempt.mission,attempt.seed,d.snapshot)||r.phase==='complete'||r.phase==='failed')return null
 return r
}
