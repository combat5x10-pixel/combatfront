// Row-major coordinates and compact codes are shared by the model response,
// persisted review, and client. A malformed row must never shift later cells.
export const terrainCodes = {
  O:'Луг', A:'Поля', F:'Лес', S:'Редколесье', H:'Склон', G:'Овраг', C:'Обрыв',
  V:'Застройка', I:'Промышленная площадка', M:'Болото',
} as const
export const waterCodes = {D:'Суша', L:'Озеро', R:'Русло', B:'Берег'} as const
export const routeCodes = {N:'Нет дороги', T:'Дорога', X:'Переправа'} as const
/** Optional typed observation. Absent on historical reviews: never rewrite their simulation. */
export const routeKindCodes={N:'Нет пути',R:'Дорога',T:'Просёлочная дорога',P:'Тропа',L:'Железная дорога',B:'Мост',F:'Брод',V:'Виадук',D:'Плотина',U:'Тоннель','?':'Тип пути не определён'} as const
export function validRouteRows(value:unknown):value is string[]{
  return Array.isArray(value)&&value.length===20&&value.every(row=>typeof row==='string'&&/^[NRTPLBFVDU?]{10}$/.test(row))
}
export function validTerrainRows(value:unknown):value is string[] {
  return Array.isArray(value) && value.length===20 && value.every(row=>
    typeof row==='string' && /^(?:[OAFSHGCVIM][DLRB][NTX]){10}$/.test(row))
}

// Local high ground, low ground, unequivocally level, or indeterminate.
export function validReliefRows(value:unknown):value is string[] {
  return Array.isArray(value) && value.length===20 && value.every(row=>
    typeof row==='string' && /^[HLP?]{10}$/.test(row))
}

// One entry per distinct deck, sorted by the reviewer independently of the
// passability grid. A long bridge may make more than one cell traversable.
export function validCrossingCenters(value:unknown):value is number[] {
  return Array.isArray(value) && value.length<=200 && value.every(i=>Number.isInteger(i) && i>=0 && i<200)
}

export interface LayoutReview {
  status:'matches'|'mismatch'|'uncertain'
  issues:string[]
}
export function validLayoutReview(value:unknown):value is LayoutReview {
  if(!value || typeof value!=='object')return false
  const v=value as LayoutReview
  return ['matches','mismatch','uncertain'].includes(v.status) && Array.isArray(v.issues) &&
    v.issues.length<=20 && v.issues.every(issue=>typeof issue==='string' && issue.trim().length>0 && issue.length<=500) &&
    (v.status==='matches'?v.issues.length===0:v.issues.length>0)
}

/** Photographic appearance is independent of whether authored routes match. */
export interface PhotoReview {
  status:'photographic'|'diagrammatic'|'uncertain'
  issues:string[]
}
export function validPhotoReview(value:unknown):value is PhotoReview {
  if(!value || typeof value!=='object')return false
  const v=value as PhotoReview
  return ['photographic','diagrammatic','uncertain'].includes(v.status) && Array.isArray(v.issues) &&
    v.issues.length<=20 && v.issues.every(issue=>typeof issue==='string' && issue.trim().length>0 && issue.length<=500) &&
    (v.status==='photographic'?v.issues.length===0:v.issues.length>0)
}
