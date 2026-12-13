/** Partition reserved cohorts when a physical group moves. Whole-unit escorts use
 * unreserved troops first, then retain the identity of every accompanying task. */
export function taggedTransferAllocations(
 claims:ReadonlyArray<{id:number;amount:number}>,sourceBefore:number,troops:number,priorityTaskId?:number,
):Map<number,number> {
 const result=new Map<number,number>()
 const physical=Math.max(0,sourceBefore),moving=Math.max(0,Math.min(physical,troops))
 if(physical<=0||moving<=0)return result
 if(priorityTaskId===undefined){
  for(const claim of claims)if(claim.amount>0)result.set(claim.id,claim.amount*moving/physical)
  return result
 }
 const chosen=claims.find(c=>c.id===priorityTaskId),selected=Math.min(Math.max(0,chosen?.amount??0),moving)
 if(selected>0)result.set(priorityTaskId,selected)
 const others=claims.filter(c=>c.id!==priorityTaskId&&c.amount>0)
 const otherTotal=others.reduce((n,c)=>n+c.amount,0),total=otherTotal+Math.max(0,chosen?.amount??0)
 const unreserved=Math.max(0,physical-total)
 const taggedEscort=Math.min(otherTotal,Math.max(0,moving-selected-unreserved))
 if(taggedEscort>0&&otherTotal>0)for(const claim of others)result.set(claim.id,taggedEscort*claim.amount/otherTotal)
 return result
}
