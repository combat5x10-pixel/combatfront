import {deterministicHash} from '../../core/deterministic'
import type {EnemyTuning} from '../../core/enemy-ai'
import {tuningFingerprint,type CommanderId} from './domain'

/** Archived opponents per commander: current, starting and evenly spaced. */
export const ARCHIVE_LIMIT=8
/** Composition of the 20-pair set: 10 control, 6 own archive, 4 other commanders. */
export const POOL_COMPOSITION={control:10,archive:6,roster:4} as const
export interface ArchivedPolicy {version:number;rulesVersion:string;fingerprint:string;policy:EnemyTuning;at:number;rating?:number;frozen?:boolean}
export type OpponentKind='control'|'archive'|'roster'
export interface PoolOpponent {kind:OpponentKind;source:string;fingerprint:string}
/** Keeps index 0 (starting) and the newest, then evenly spaced intermediates. */
export function selectArchive(entries:readonly ArchivedPolicy[],limit=ARCHIVE_LIMIT):ArchivedPolicy[]{
 const sorted=[...entries].sort((a,b)=>a.version-b.version||a.at-b.at)
 if(sorted.length<=limit)return sorted
 const picks=new Set<number>()
 for(let i=0;i<limit;i++)picks.add(Math.round(i*(sorted.length-1)/(limit-1)))
 return [...picks].sort((a,b)=>a-b).map(i=>sorted[i])
}
/** Adds an accepted version; superseded entries are frozen with their rating. */
export function archivePolicy(entries:readonly ArchivedPolicy[]|undefined,entry:ArchivedPolicy):ArchivedPolicy[]{
 const list=(entries??[]).filter(e=>e.fingerprint!==entry.fingerprint||e.version!==entry.version).map(e=>({...e,frozen:true}))
 return selectArchive([...list,{...entry,frozen:false}])
}
/** Deterministic in the trial seed: a repeated trial draws the same opponents.
 * Each half (training/validation) receives the same 5/3/2 split; missing
 * archive or roster entries fall back to the control policy and say so. */
export function opponentSchedule(seed:number,pairs:number,control:EnemyTuning,archive:readonly ArchivedPolicy[],roster:ReadonlyArray<{id:CommanderId;policy:EnemyTuning}>):{opponents:PoolOpponent[];policies:Record<string,EnemyTuning>}{
 const policies:Record<string,EnemyTuning>={},opponents:PoolOpponent[]=[]
 const add=(kind:OpponentKind,source:string,policy:EnemyTuning)=>{const fingerprint=tuningFingerprint(policy);policies[fingerprint]??=structuredClone(policy);opponents.push({kind,source,fingerprint})}
 const half=pairs/2,share=(n:number)=>Math.round(n*half/20)
 for(const offset of [0,half]){
  const kinds:OpponentKind[]=[...Array(share(POOL_COMPOSITION.archive)).fill('archive'),...Array(share(POOL_COMPOSITION.roster)).fill('roster')]
  while(kinds.length<half)kinds.push('control')
  // Fisher-Yates with deterministicHash: positions of each kind within the half.
  for(let i=kinds.length-1;i>0;i--){const j=deterministicHash(seed>>>0,'pool-order',offset,i)%(i+1);[kinds[i],kinds[j]]=[kinds[j],kinds[i]]}
  kinds.forEach((kind,i)=>{
   const index=offset+i
   if(kind==='archive'&&archive.length){const pick=archive[deterministicHash(seed>>>0,'pool-archive',index)%archive.length];add('archive',`archive:v${pick.version}`,pick.policy)}
   else if(kind==='roster'&&roster.length){const pick=roster[deterministicHash(seed>>>0,'pool-roster',index)%roster.length];add('roster',pick.id,pick.policy)}
   else add('control',kind==='control'?'control':`control:fallback-${kind}`,control)
  })
 }
 return {opponents,policies}
}
