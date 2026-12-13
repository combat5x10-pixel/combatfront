import {tacticalContentHash} from '../tactics/fingerprint'
import type {VerificationPair} from './verification-evidence'
export interface MechanismEvidence {scope:'paired_exercise';pairs:number[];changedPairs:number[];sourceEvidenceIds:string[];status:'awaiting_trace'|'action_change_observed'|'no_action_change_observed';causality:'not_established'}
/** A different numeric fingerprint is not evidence that a decision changed.
 * Compare actual recorded orders on the same exercise, and label the remaining
 * gap to the original real-battle episode explicitly. Archived absent bytes
 * never count as identical action traces. */
export function mechanismEvidence(rows:VerificationPair[],sourceEvidenceIds:string[],prior?:MechanismEvidence):MechanismEvidence{
 const pairs=new Set(prior?.pairs??[]),changed=new Set(prior?.changedPairs??[])
 rows.forEach((row,index)=>{
  const before=row.before.visual,after=row.after.visual
  if(pairs.has(index)||!before?.complete||!after?.complete||before.ref||after.ref)return
  pairs.add(index)
  const orders=(v:NonNullable<typeof before>)=>v.orders.filter(o=>o.side==='red').map(({tick,type,from,to,percent})=>({tick,type,from,to,percent}))
  if(tacticalContentHash(orders(before))!==tacticalContentHash(orders(after)))changed.add(index)
 })
 return {scope:'paired_exercise',pairs:[...pairs].sort((a,b)=>a-b),changedPairs:[...changed].sort((a,b)=>a-b),sourceEvidenceIds:[...new Set([...(prior?.sourceEvidenceIds??[]),...sourceEvidenceIds])],status:changed.size?'action_change_observed':pairs.size?'no_action_change_observed':'awaiting_trace',causality:'not_established'}
}
