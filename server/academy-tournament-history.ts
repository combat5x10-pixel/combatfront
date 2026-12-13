import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import {academyIntegrityHash} from './academy-integrity'
import type {AcademyState} from '../src/game/academy/domain'
import type {TournamentBout} from '../src/game/academy/benchmarks'
import {tournamentEvidencePolicy} from '../src/game/academy/tournament-compatibility'

// Completed bouts can outlive hundreds of further account writes while their
// season is still running. Keep standings/replay pointers live; move the exact
// detailed evidence into the SAME guarded transaction as the account.
const details=['policyFingerprints','tacticalExecution','liveOrders'] as const
const size=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value)).length
const canonical=(value:any):any=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value
const digest=(value:unknown)=>tacticalContentHash(canonical(value))
const readDigest=(value:unknown)=>academyIntegrityHash(canonical(value))
type ArchivedBout=TournamentBout & {evidenceRef?:string}
function summary(bout:ArchivedBout,ref:string,project=false):ArchivedBout{
 const next={...bout,evidenceRef:ref}
 if(project)next.evidencePolicies={revision:1,blue:tournamentEvidencePolicy(bout.policyFingerprints?.[bout.fixture.blue]),red:tournamentEvidencePolicy(bout.policyFingerprints?.[bout.fixture.red])}
 for(const key of details)delete next[key]
 return next
}
export function compactTournamentEvidence(state:AcademyState,entries:any[],underPressure=true):void{
 for(const season of state.tournaments??[])season.results=season.results.map((bout:ArchivedBout)=>{
  // Already compact storage read by an unrelated writer needs no hydration.
  if(bout.evidenceRef&&details.every(key=>bout[key]===undefined))return bout
  const {evidenceRef:previous,evidencePolicies:_projection,...original}=bout
  if(!previous&&!underPressure)return bout
  const detailSize=details.reduce((n,key)=>n+(bout[key]===undefined?0:size(bout[key])),0)
  if(!previous&&detailSize<2048)return bout
  const payload={seasonId:season.id,bout:original}
  const ref=`tournament-bout:${digest(payload)}`
  if(previous!==ref)entries.push({kind:'tournament-bout',id:ref,at:bout.completedAt??0,payload})
  return summary(original,ref,true)
 })
}

/** Load only explicitly requested evidence when a selector is supplied.
 * A missing/cross-account/corrupt row fails closed, never a new score. */
export async function hydrateTournamentEvidence<T extends Pick<AcademyState,'tournaments'>>(db:any,uid:string,state:T,select?:(season:NonNullable<AcademyState['tournaments']>[number],bout:TournamentBout)=>boolean):Promise<T>{
 const wanted=(season:any,bout:TournamentBout)=>!select||select(season,bout)
 const refs=[...new Set((state.tournaments??[]).flatMap(s=>s.results.filter(b=>wanted(s,b)).map((b:ArchivedBout)=>b.evidenceRef).filter((r):r is string=>!!r)))]
 if(!refs.length)return state
 const rows=new Map<string,any>()
 for(let offset=0;offset<refs.length;offset+=40){
  const page=await db.prepare("SELECT id,payload FROM academy_history WHERE uid=? AND kind='tournament-bout' AND id IN (SELECT value FROM json_each(?))").bind(uid,JSON.stringify(refs.slice(offset,offset+40))).all()
  for(const row of page.results??[])rows.set(row.id,JSON.parse(row.payload))
 }
 for(const season of state.tournaments??[])season.results=await Promise.all(season.results.map(async(bout:ArchivedBout)=>{
  if(!bout.evidenceRef||!wanted(season,bout))return bout
  const saved=rows.get(bout.evidenceRef)
  const {evidenceRef:_ref,evidencePolicies:_projection,...original}=bout,full=details.some(key=>bout[key]!==undefined)
  const expected=full?summary(bout,bout.evidenceRef,bout.evidencePolicies?.revision===1):bout
  if(!saved||saved.seasonId!==season.id||saved.bout?.fixture?.index!==bout.fixture.index||`tournament-bout:${await readDigest(saved)}`!==bout.evidenceRef||await readDigest(summary(saved.bout,bout.evidenceRef,bout.evidencePolicies?.revision===1))!==await readDigest(expected)||full&&`tournament-bout:${await readDigest({seasonId:season.id,bout:original})}`!==bout.evidenceRef)
   throw Object.assign(Error('Не удалось прочитать архив матча. Сохранённый бой не изменён; повторите загрузку.'),{status:503})
  return {...saved.bout,evidenceRef:bout.evidenceRef}
 }))
 return state
}

/** Preserve hydrated details after save without reading them from D1 again.
 * In particular, use the newly archived visual pointers, not old inline frames. */
export function retainTournamentEvidence(stored:AcademyState,source:AcademyState):void{
 for(const season of stored.tournaments??[]){
  const originals=source.tournaments?.find(s=>s.id===season.id)?.results??[]
  season.results=season.results.map((bout:ArchivedBout)=>{
   if(!bout.evidenceRef)return bout
   const original=originals.find(b=>b.fixture.index===bout.fixture.index)
   if(!original)return bout
   const full={...bout}
   for(const key of details)if(original[key]!==undefined)(full as any)[key]=original[key]
   return full
  })
 }
}
