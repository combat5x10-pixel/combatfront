import type {StaffReport} from './reports'
export type StaffReportItem=Pick<StaffReport,'id'|'title'|'count'|'side'|'finishedAt'|'durationSeconds'>
export const asksForLatestReport=(text:string)=>/(?:последн\S*|крайн\S*|предыдущ\S*|останн\S*|минул\S*)\s+(?:(?:наш|мой|мого|нашего)\S*\s+)?(?:бо[йяюе]|бій|битв|сражен|отч[её]т|звіт)/iu.test(text)
export function mergeReportItems(local:StaffReportItem[],cloud:StaffReportItem[]):StaffReportItem[]{
 return [...local,...cloud.filter(v=>!local.some(l=>l.id===v.id))].sort((a,b)=>b.finishedAt-a.finishedAt||b.id.localeCompare(a.id))
}
