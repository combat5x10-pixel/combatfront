import {ACADEMY_RULES,academyRatingRules} from '../src/game/academy/domain'
import type {RatingEntry} from '../src/game/academy/elo'
import {playerRatingUpdate} from '../src/game/academy/league'
import {boutScore} from '../src/game/academy/elo'
import type {TournamentBout} from '../src/game/academy/benchmarks'

type Db=any
const key=(e:Pick<RatingEntry,'id'|'version'>)=>`${e.id}@${e.version}`
/** League table (migration 0034). An unavailable table reads as an empty league:
 * ratings only calibrate the ladder and never block unrelated academy work. */
const ratingTable=async(db:Db)=>!!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='commander_rating'").first()
export async function readCommanderRatings(db:Db,uid:string,rulesVersion=ACADEMY_RULES):Promise<Record<string,RatingEntry>>{
 try{
  if(!await ratingTable(db))return {}
  const rows=(await db.prepare('SELECT commander,version,rating,played,frozen,updated_at FROM commander_rating WHERE uid=? AND rules_version=?').bind(uid,rulesVersion).all())?.results??[]
  return Object.fromEntries(rows.map((r:any)=>{const e:RatingEntry={id:r.commander,version:Number(r.version),rating:Number(r.rating),played:Number(r.played),frozen:!!r.frozen,updatedAt:Number(r.updated_at)};return [key(e),e]}))
 }catch(error){if(!/no such table/i.test(String((error as Error)?.message)))console.warn('[academy] League ratings unavailable:',String((error as Error)?.message).slice(0,120));return {}}
}
export async function writeCommanderRatings(db:Db,uid:string,entries:RatingEntry[],rulesVersion=ACADEMY_RULES):Promise<void>{
 if(!entries.length||!await ratingTable(db))return
 const statement='INSERT INTO commander_rating(uid,commander,version,rules_version,rating,played,frozen,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(uid,commander,version,rules_version) DO UPDATE SET rating=excluded.rating,played=excluded.played,frozen=excluded.frozen,updated_at=excluded.updated_at'
 const batch=entries.map(e=>db.prepare(statement).bind(uid,e.id,e.version,rulesVersion,e.rating,e.played,e.frozen?1:0,e.updatedAt))
 if(typeof db.batch==='function')await db.batch(batch);else for(const s of batch)await s.run()
}
/** Real player battles move the player's rating only; academy admission never reads it. */
export async function recordPlayerBout(db:Db,uid:string,bout:TournamentBout,commanderVersion:number,now:number):Promise<void>{
 const side=bout.fixture.blue==='player'?'blue':bout.fixture.red==='player'?'red':undefined
 if(!side||!bout.winner)return
 const commander=String(side==='blue'?bout.fixture.red:bout.fixture.blue)
 // Ratings are separate per rule mode; classic keeps the existing key.
 const rules=academyRatingRules(bout.fixture.fieldRules)
 try{
  const table=await readCommanderRatings(db,uid,rules),next=playerRatingUpdate(table,{id:commander,version:commanderVersion},boutScore(bout.winner,side),now)
  await writeCommanderRatings(db,uid,[next['player@0']],rules)
 }catch(error){console.warn('[academy] Player rating deferred:',String((error as Error)?.message).slice(0,120))}
}
/** Championship showcase: Elo of the current versions (score stays in the report). */
export async function commanderRatingBoard(db:Db,uid:string,fieldRules?:import('../src/core/types').FieldRulesChoice){
 const table=await readCommanderRatings(db,uid,academyRatingRules(fieldRules))
 return Object.values(table).filter(e=>!e.id.startsWith('ladder:')).sort((a,b)=>b.rating-a.rating||a.id.localeCompare(b.id)).map(e=>({commander:e.id,version:e.version,rating:Math.round(e.rating),played:e.played,frozen:!!e.frozen,updatedAt:e.updatedAt}))
}
