/** A message may select only an exact saved case belonging to the current account. */
export function serviceCaseRoute(detail: unknown, currentUid: string | null | undefined): {section:'investigations';caseId?:string;ownerUid?:string} | null {
  if (detail == null) return {section:'investigations'}
  if (typeof detail !== 'object') return null
  const value = detail as {caseId?:unknown;ownerUid?:unknown}
  if (value.ownerUid !== undefined && value.ownerUid !== currentUid) return null
  if (value.caseId === undefined) return {section:'investigations'}
  if (!currentUid || value.ownerUid !== currentUid || typeof value.caseId !== 'string'
    || !/^(battalion|brigade):[A-Za-z0-9_-]{1,180}(?::[A-Za-z0-9_-]{1,100})?$/.test(value.caseId)) return null
  return {section:'investigations',caseId:value.caseId,ownerUid:currentUid}
}

export function serviceCaseSelection<T extends {id:string;status:string;subject?:unknown}>(id:string, cases:T[]): {item:T;filter:'open'|'closed'} | undefined {
  const item=cases.find(value=>value.id===id)
  return item?{item,filter:!item.subject||['closed_no_violation','closed_training_required','archived_legacy'].includes(item.status)?'closed':'open'}:undefined
}
