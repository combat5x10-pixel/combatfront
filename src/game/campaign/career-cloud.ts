import {auth} from '../../firebase/config'
import {brigadeApi} from '../brigade/network'
import {readCampaign,saveCampaign,IS_CAMPAIGN_PREVIEW} from './progress'
import {careerRequest,mergeCareer,type CareerResponse} from './career-merge'
import type {PlayableChapter} from './catalog'

const running=new Map<string,Promise<void>>()
const pending=new Set<string>()
let inspectedOwner:string|undefined
export const CAMPAIGN_SYNCED='combat:campaign-career-synced'

async function sync(uid:string,chapter:PlayableChapter) {
  for(let pass=0;pass<4;pass++){
    if(IS_CAMPAIGN_PREVIEW || auth.currentUser?.uid!==uid || navigator.onLine===false)return
    const request=careerRequest(readCampaign(uid,chapter),chapter)
    const response=await brigadeApi<CareerResponse>('campaign-career',request)
    if(auth.currentUser?.uid!==uid)return
    const latest=readCampaign(uid,chapter)
    const merged=mergeCareer(latest,request,response)
    if(JSON.stringify(merged)!==JSON.stringify(latest)){
      saveCampaign(uid,merged,chapter)
      window.dispatchEvent(new CustomEvent(CAMPAIGN_SYNCED,{detail:{uid,chapter}}))
    }
    if(!merged.cloud?.pendingResets?.length && merged.completed.every(id=>response.completed.some(v=>v===id))){
      pending.delete(JSON.stringify([uid,chapter]))
      return
    }
  }
}

export function syncCampaignChapter(uid:string,chapter:PlayableChapter):Promise<void>{
  const key=JSON.stringify([uid,chapter])
  pending.add(key)
  const current=running.get(key)
  if(current)return current
  const work=sync(uid,chapter).finally(()=>running.delete(key))
  running.set(key,work)
  return work
}

export async function syncPendingCampaignCareers():Promise<void> {
  const uid=auth.currentUser?.uid
  if(!uid || IS_CAMPAIGN_PREVIEW)return
  const inspect=inspectedOwner!==uid
  inspectedOwner=uid
  const work:Promise<void>[]=[]
  for(const chapter of ['kombat','company-memories'] as const){
    const key=JSON.stringify([uid,chapter])
    const local=inspect?readCampaign(uid,chapter):undefined
    if (pending.has(key) || local?.completed.length || local?.cloud?.pendingResets?.length){
      work.push(syncCampaignChapter(uid,chapter))
    }
  }
  await Promise.all(work)
}
