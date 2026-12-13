import sitePublic from '../../../deployment/site.public.json'
import { createMatchConfig, isSupportedMatchConfig } from '@core/match'
import type { MatchConfig } from '@core/types'
import { missionVariant } from './mission01'
import { MISSIONS, chapterMissions, chapterFor, isMissionId, missionUnlocked, type MissionId, type PlayableChapter } from './catalog'
import type { ScenarioEvent } from './scenarios'
import type { CompanyState } from './companyLogic'

export interface CampaignAttempt { careerGeneration?:string; id:string; mission:MissionId; scenarioRevision?:2|4; seed:number; startedAt:number; config:MatchConfig }
export interface CampaignResult { company?:CompanyState; attemptId:string; mission?:MissionId; success:boolean; battleWon?:boolean; duration:number; losses:number; enemyLosses:number; seed:number; finishedAt:number; responseSeconds?:number|null; scoutsRetained?:number; rearTroops?:number; pursued?:boolean; firstCompletion?:boolean; reason?:string; events?:ScenarioEvent[]; evacuated?:number; initialCohort?:number; shots?:number; moves?:number; earlyContact?:boolean; neutralizedBy?:string|null;completedStages?:string[]; replayId?:string; replayAvailable?:boolean }
export interface CampaignProof {attemptId:string; seed:number; finishedAt:number}
export interface CampaignCloudState {generation:string; pendingResets?:string[]; proofs?:Partial<Record<MissionId,CampaignProof>>}
export interface CampaignProgress { cloud?:CampaignCloudState; revision:1; completed:string[]; active:CampaignAttempt|null; lastResult:CampaignResult|null; history?:Partial<Record<MissionId,CampaignResult>>; recentSeeds?:Partial<Record<MissionId,number[]>>; updatedMission?:MissionId; pendingReport?:string }
export const IS_CAMPAIGN_PREVIEW=typeof __CAMPAIGN_PREVIEW__!=='undefined'&&__CAMPAIGN_PREVIEW__
export const MAIN_GAME_URL=sitePublic.mainGameUrl
const key=(uid:string,chapter:PlayableChapter='kombat')=>`combat_campaign_v1:${uid}${chapter==='kombat'?'':':company-memories'}`
function validResult(v:unknown):v is CampaignResult {
  const r=v as CampaignResult|null
  return !!r&&typeof r.attemptId==='string'&&typeof r.success==='boolean'&&[r.seed,r.duration,r.losses,r.enemyLosses,r.finishedAt].every(n=>Number.isFinite(n)&&n>=0)&&(r.mission===undefined||isMissionId(r.mission))
}
export function readCampaign(uid:string,chapter:PlayableChapter='kombat'):CampaignProgress {
  const empty:CampaignProgress={revision:1,completed:[],active:null,lastResult:null,history:{},recentSeeds:{}}
  try {
    const v=JSON.parse(localStorage.getItem(key(uid,chapter))??'null') as CampaignProgress|null
    if(v?.revision!==1)return empty
    const MISSION_IDS=chapterMissions(chapter)
    const completed=MISSION_IDS.filter(id=>Array.isArray(v.completed)&&v.completed.includes(id))
    const a=v.active,history:Partial<Record<MissionId,CampaignResult>>={},recentSeeds:Partial<Record<MissionId,number[]>>={}
    for(const id of MISSION_IDS){if(validResult(v.history?.[id]))history[id]=v.history![id];if(Array.isArray(v.recentSeeds?.[id]))recentSeeds[id]=v.recentSeeds![id]!.filter(Number.isFinite).slice(-3)}
    const lastResult=validResult(v.lastResult)?{...v.lastResult,mission:v.lastResult.mission??'01' as MissionId}:null
    if(lastResult&&!history[lastResult.mission])history[lastResult.mission]=lastResult
    return {revision:1,...(v.cloud?{cloud:v.cloud}:{}),completed,history,recentSeeds,lastResult,...(lastResult&&v.pendingReport===lastResult.attemptId?{pendingReport:v.pendingReport}:{}),updatedMission:a&&isMissionId(a.mission)&&a.scenarioRevision!==(a.mission==='01'?2:4)?a.mission:undefined,active:a&&isMissionId(a.mission)
      &&chapterFor(a.mission)===chapter&&a.scenarioRevision===(a.mission==='01'?2:4)&&typeof a.id==='string'&&a.id.startsWith('CAMP-')
      &&Number.isFinite(a.startedAt)&&isSupportedMatchConfig(a.config)&&a.config.seed===a.seed&&a.config.mapId===MISSIONS[a.mission].mapId?a:null}
  }catch{return empty}
}
export function saveCampaign(uid:string,progress:CampaignProgress,chapter:PlayableChapter='kombat'):void {localStorage.setItem(key(uid,chapter),JSON.stringify(progress))}
export function startCampaignAttempt(uid:string,sameSeed=false,mission:MissionId='01'):CampaignAttempt {
  const chapter=chapterFor(mission),p=readCampaign(uid,chapter)
  if(!missionUnlocked(mission,p.completed))throw new Error('Сначала завершите предыдущую миссию')
  const last=p.history?.[mission]??(p.lastResult?.mission===mission?p.lastResult:null)
  let seed=createMatchConfig(MISSIONS[mission].mapId,'blue').seed
  if(sameSeed&&last)seed=last.seed
  else{
    const recent=(p.recentSeeds?.[mission]??(last?[last.seed]:[])).slice(-2).map(missionVariant)
    while(recent.includes(missionVariant(seed)))seed=(seed+1)>>>0
  }
  const randomId=Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,'0')).join('')
  const active:CampaignAttempt={id:`CAMP-${randomId}`,careerGeneration:p.cloud?.pendingResets?.at(-1)??p.cloud?.generation??'initial',mission,scenarioRevision:mission==='01'?2:4,seed,startedAt:Date.now(),config:createMatchConfig(MISSIONS[mission].mapId,'blue',seed)}
  saveCampaign(uid,{...p,active,recentSeeds:{...p.recentSeeds,[mission]:[...(p.recentSeeds?.[mission]??[]),seed].slice(-3)}},chapter)
  return active
}
function queueCareerSync(uid:string, chapter:PlayableChapter):void {
  if (typeof window==='undefined' || IS_CAMPAIGN_PREVIEW) return
  void import('./career-cloud').then(client=>client.syncCampaignChapter(uid,chapter)).catch(()=>{
    // The local receipt remains in the chapter. Reconnect/return retries it.
  })
}

export function finishCampaignAttempt(uid:string,result:CampaignResult):CampaignResult|null {
  const chapter=chapterFor(result.mission??'01'),p=readCampaign(uid,chapter),a=p.active
  if(!a||a.id!==result.attemptId||result.seed!==a.seed||!validResult(result)||result.mission&&result.mission!==a.mission)return null
  const cloud:CampaignCloudState=p.cloud??{generation:'initial'}
  const currentGeneration=cloud.pendingResets?.at(-1)??cloud.generation
  const earned=result.success && (a.careerGeneration??'initial')===currentGeneration
  const saved={...result,mission:a.mission,firstCompletion:earned&&!p.completed.includes(a.mission)}
  const completed=chapterMissions(chapter).filter(id=>p.completed.includes(id)||earned&&id===a.mission)
  if (earned && !cloud.proofs?.[a.mission]) {
    cloud.proofs={...cloud.proofs,[a.mission]:{attemptId:a.id,seed:a.seed,finishedAt:result.finishedAt}}
  }
  saveCampaign(uid,{...p,cloud,active:null,lastResult:saved,pendingReport:saved.attemptId,completed,history:{...p.history,[a.mission]:saved}},chapter)
  if(earned)queueCareerSync(uid,chapter)
  return saved
}

/** A fresh identity prevents restoring the abandoned battlefield. Earned progress is retained. */
export function restartCampaignAttempt(uid:string,expectedId:string,newVariant=false):CampaignAttempt {
  const chapter:PlayableChapter=readCampaign(uid,'company-memories').active?.id===expectedId?'company-memories':'kombat'
  const p=readCampaign(uid,chapter),active=p.active
  if(!active||active.id!==expectedId)throw new Error('Эта попытка уже завершена')
  if(newVariant)return startCampaignAttempt(uid,false,active.mission)
  const randomId=Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,'0')).join('')
  const next:CampaignAttempt={...active,config:createMatchConfig(active.config.mapId,'blue',active.seed),id:`CAMP-${randomId}`,startedAt:Date.now()}
  saveCampaign(uid,{...p,active:next},chapter)
  return next
}

export function resetCampaign(uid:string,chapter:PlayableChapter='kombat'):void {
  const prior=readCampaign(uid,chapter).cloud??{generation:'initial'}
  const next=Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,'0')).join('')
  const cloud={generation:prior.generation,pendingResets:[...prior.pendingResets??[],next]}
  saveCampaign(uid,{revision:1,cloud,completed:[],active:null,lastResult:null,history:{},recentSeeds:{}},chapter)
  queueCareerSync(uid,chapter)
}

/** Accepting the report never grants progression a second time. */
export function acknowledgeCampaignResult(uid:string, attemptId:string):void {
  const chapter:PlayableChapter=readCampaign(uid,'company-memories').pendingReport===attemptId?'company-memories':'kombat'
  const progress=readCampaign(uid,chapter)
  if(progress.pendingReport!==attemptId)return
  const {pendingReport:_,...acknowledged}=progress
  saveCampaign(uid,acknowledged,chapter)
}

/** Replay completion may arrive after a new attempt has already started. */
export function markCampaignReplayReady(uid:string,attemptId:string,replayId:string):CampaignResult|null {
  const company=readCampaign(uid,'company-memories')
  const chapter:PlayableChapter=Object.values(company.history??{}).some(r=>r?.attemptId===attemptId)?'company-memories':'kombat'
  const progress=chapter==='company-memories'?company:readCampaign(uid)
  const entry=Object.entries(progress.history??{}).find(([,result])=>result?.attemptId===attemptId)
  if(!entry)return null
  const [id,previous]=entry
  const result={...previous!,replayId,replayAvailable:true}
  saveCampaign(uid,{...progress,history:{...progress.history,[id]:result},
    lastResult:progress.lastResult?.attemptId===attemptId?result:progress.lastResult},chapter)
  return result
}
