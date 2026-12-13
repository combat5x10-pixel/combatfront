import {deterministicHash} from '../../core/deterministic'
import type {EnemyTuning} from '../../core/enemy-ai'
import type {MapId} from '../../core/maps/types'
import {startTournamentBout,advanceTournamentBout,type TournamentBoutCheckpoint} from './benchmarks'
import {ACADEMY_DIFFICULTY,ACADEMY_RULES,tuningFingerprint} from './domain'
import {applyElo,boutScore,LADDER_IDS,type RatingEntry} from './elo'
import {TRAINING_MAPS,VALIDATION_MAPS} from './map-tiers'

/** Background league, separate from admission: round robin of the current
 * versions of the 18 commanders and the frozen archive/ladder anchors. One map
 * per cycle (rotating through training and validation maps — never holdout),
 * both sides of every pairing. Ratings live in D1 table commander_rating. */
export const LEAGUE_MAPS:readonly MapId[]=[...TRAINING_MAPS,...VALIDATION_MAPS]
export interface LeagueParticipant {id:string;version:number;policy:EnemyTuning;frozen:boolean}
export interface LeagueFixture {cycle:number;index:number;a:{id:string;version:number};b:{id:string;version:number};mapId:MapId;seed:number;aSide:'blue'|'red'}
export interface AcademyLeague {revision:1;rulesVersion:string;cycle:number;index:number;played:number;active?:{fixture:LeagueFixture;fingerprints:[string,string];battle:TournamentBoutCheckpoint};lastAt?:number}
export const createLeague=():AcademyLeague=>({revision:1,rulesVersion:ACADEMY_RULES,cycle:0,index:0,played:0})
const order=(p:LeagueParticipant[])=>[...p].sort((a,b)=>a.id.localeCompare(b.id)||a.version-b.version)
/** Pairings that include at least one moving (current) participant; frozen
 * anchors never play each other because neither rating may change. */
export function leagueFixtures(cycle:number,participants:LeagueParticipant[]):LeagueFixture[]{
 const list=order(participants),mapId=LEAGUE_MAPS[cycle%LEAGUE_MAPS.length],out:LeagueFixture[]=[]
 for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
  if(list[i].frozen&&list[j].frozen)continue
  for(const aSide of ['red','blue'] as const)out.push({cycle,index:out.length,a:{id:list[i].id,version:list[i].version},b:{id:list[j].id,version:list[j].version},mapId,seed:deterministicHash(0x1ea9,cycle,list[i].id,list[i].version,list[j].id,list[j].version,aSide),aSide})
 }
 return out
}
/** One bounded slice of the next league bout. Returns rating updates when a
 * bout finishes; the caller persists them atomically with the cursor. */
export function advanceLeague(input:AcademyLeague,participants:LeagueParticipant[],ratings:Record<string,RatingEntry>,now:number,maxTicks=1200,budgetMs=1500):{league:AcademyLeague;ratings:Record<string,RatingEntry>;finished?:LeagueFixture;cycleCompleted?:boolean}{
 const league=structuredClone(input),table=structuredClone(ratings)
 if(league.rulesVersion!==ACADEMY_RULES)return {league:createLeague(),ratings:table}
 const fixtures=leagueFixtures(league.cycle,participants)
 if(!fixtures.length)return {league,ratings:table}
 if(league.index>=fixtures.length){league.cycle++;league.index=0;return {league,ratings:table,cycleCompleted:true}}
 const f=fixtures[league.index],find=(e:{id:string;version:number})=>participants.find(p=>p.id===e.id&&p.version===e.version)
 const a=find(f.a),b=find(f.b)
 if(!a||!b){delete league.active;league.index++;return {league,ratings:table}}
 const fingerprints:[string,string]=[tuningFingerprint(a.policy),tuningFingerprint(b.policy)]
 // A changed policy invalidates the half-played bout instead of mixing versions.
 if(league.active&&(JSON.stringify(league.active.fixture)!==JSON.stringify(f)||league.active.fingerprints.join()!==fingerprints.join()))delete league.active
 const blue=f.aSide==='blue'?a:b,red=f.aSide==='blue'?b:a
 league.active??={fixture:f,fingerprints,battle:startTournamentBout({index:f.index,pair:f.index,leg:0,seed:f.seed,mapId:f.mapId,blue:'friendly:0',red:'enemy:0'},{'friendly:0':blue.policy,'enemy:0':red.policy} as Parameters<typeof startTournamentBout>[1],ACADEMY_DIFFICULTY,2)}
 const step=advanceTournamentBout(league.active.battle,maxTicks,budgetMs)
 league.active.battle=step.checkpoint
 if(!step.result)return {league,ratings:table}
 for(const p of [a,b]){const key=`${p.id}@${p.version}`;table[key]??={id:p.id,version:p.version,rating:1500,played:0,updatedAt:now};table[key].frozen=p.frozen}
 applyElo(table,f.a,f.b,boutScore(step.result.winner,f.aSide),now)
 delete league.active;league.index++;league.played++;league.lastAt=now
 return {league,ratings:table,finished:f}
}
/** Ladder anchors join the league so the ladder can be frozen with measured ratings. */
export const ladderParticipants=(ladder:{opponents:Array<{id:string;policy:EnemyTuning}>},frozen:boolean):LeagueParticipant[]=>ladder.opponents.filter(o=>LADDER_IDS.includes(o.id as any)).map(o=>({id:o.id,version:0,policy:o.policy,frozen}))
/** The player's real battles move only the player's rating: the commander side
 * is treated as frozen, so a player never influences admission or the ladder. */
export function playerRatingUpdate(table:Record<string,RatingEntry>,commander:{id:string;version:number},score:number,now:number):Record<string,RatingEntry>{
 const next=structuredClone(table),key=`${commander.id}@${commander.version}`,original=next[key]
 next[key]={...(original??{id:commander.id,version:commander.version,rating:1500,played:0,updatedAt:now}),frozen:true}
 applyElo(next,{id:'player',version:0},commander,score as 0|.5|1,now)
 if(original)next[key]=original;else delete next[key]
 return next
}
