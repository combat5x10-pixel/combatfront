import type { GameState } from '@core/mechanics/mechanic1/game-types'
import type { PlayerAction } from '@core/types'
import { createMission01, missionOrder, PHASE_LABELS, recordMissionCommand, updateMission01, type Mission01Runtime } from './mission01'
import { OPERATIONS } from './operations'
import { createScenario, recordScenarioCommand, updateScenario, type ScenarioRuntime } from './scenarios'
import type { CampaignAttempt } from './progress'
import { companyNumber } from './company'
export type CampaignRuntime=Mission01Runtime|ScenarioRuntime
export function createCampaignRuntime(s:GameState,a:CampaignAttempt,saved?:unknown):CampaignRuntime {
  return a.mission==='01'?createMission01(a.seed,saved):createScenario(s,a.mission,a.seed,saved)
}
export function updateCampaign(s:GameState,r:CampaignRuntime):PlayerAction[]{return r.revision===2?updateMission01(s,r):updateScenario(s,r)}
export function recordCampaignCommand(s:GameState,r:CampaignRuntime,a:PlayerAction):void {if(r.revision===2)recordMissionCommand(s,r,a);else recordScenarioCommand(s,r,a)}
export function campaignLabel(r:CampaignRuntime):string {return r.revision===2?PHASE_LABELS[r.phase]:`${companyNumber(r.mission)} · ${r.stage+1}/${OPERATIONS[r.mission].stages.length} · ${OPERATIONS[r.mission].stages[r.stage].title}`}
export function campaignOrder(r:CampaignRuntime):{title:string;text:string;help:string} {
  if(r.revision===2)return missionOrder(r.phase)
  const goal=OPERATIONS[r.mission].stages[r.stage]
  return {title:`${r.stage+1}/${OPERATIONS[r.mission].stages.length} · ${goal.title}`,text:goal.radio,help:goal.help}
}
