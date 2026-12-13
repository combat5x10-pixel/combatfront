import {chapterMissions,type MissionId,type PlayableChapter} from './catalog'
import type {CampaignProgress,CampaignProof} from './progress'

export interface CareerRequest {
  chapter:PlayableChapter
  generation:string
  resetFrom?:string
  missions:Array<{mission:MissionId}&Partial<CampaignProof>>
}
export interface CareerResponse {chapter:PlayableChapter; generation:string; completed:MissionId[]}

export function careerRequest(progress:CampaignProgress,chapter:PlayableChapter):CareerRequest {
  const cloud=progress.cloud??{generation:'initial'}
  const resets=cloud.pendingResets??[]
  const missions=chapterMissions(chapter).filter(mission=>progress.completed.includes(mission)).map(mission=>{
    // The latest local report may be a later defeat. Preserve the first
    // winning receipt separately and still honour legacy earned mission ids.
    const history=progress.history?.[mission]
    const proof=cloud.proofs?.[mission]??(history?.success?history:undefined)
    return proof && /^CAMP-[a-f0-9]{32}$/.test(proof.attemptId) && proof.finishedAt>0
      ? {mission,attemptId:proof.attemptId,seed:proof.seed,finishedAt:proof.finishedAt}
      : {mission}
  })
  return {chapter,generation:resets[0]??cloud.generation,...(resets.length?{resetFrom:cloud.generation}:{}),
    missions:resets.length>1?[]:missions}
}

/** Merge into the newest local snapshot, even when a new mission or reset
 * finished during the request. A stale tab cannot undo a later chapter reset. */
export function mergeCareer(progress:CampaignProgress,sent:CareerRequest,reply:CareerResponse):CampaignProgress {
  const cloud=progress.cloud??{generation:'initial'}
  const pending=cloud.pendingResets??[]
  if(reply.chapter!==sent.chapter || (sent.resetFrom??sent.generation)!==cloud.generation ||
     (sent.resetFrom!==undefined && pending[0]!==sent.generation))return progress
  if(reply.generation!==sent.generation){
    // A different device already restarted this chapter. Retain the device's
    // battle reports, but do not import milestones from the obsolete run.
    return {...progress,completed:[...reply.completed],cloud:{generation:reply.generation}}
  }
  const pendingResets=sent.resetFrom===undefined?pending:pending.slice(1)
  if(pendingResets.length)return {...progress,cloud:{...cloud,generation:reply.generation,pendingResets}}
  const completed=chapterMissions(sent.chapter).filter(id=>progress.completed.includes(id)||reply.completed.includes(id))
  return {...progress,completed,cloud:{...cloud,generation:reply.generation,pendingResets:[]}}
}
