import type {EnemyTuning} from './enemy-ai'
export interface CommanderExperience {battles:number;wins:number;losses:number;unknown:number;pressure:Record<'rear'|'flank'|'concentration'|'recon',number>;recent:Array<{id:string;finishedAt:number;title:string;outcome:string;known:boolean;lessons:Array<{seconds:number;title:string;fact:string;proposal:string}>;recommendations:string[]}>}
export interface CommanderMemory {revision:1;mode:string;faction:string;studiedLessons?:Array<{id:string;at:number;text:string;source:string;reportId:string;title:string}>;officers:Record<string,CommanderExperience>;migrating?:boolean}
/** Experience changes preferences, never the user's command clock or unit statistics. */
export function experiencedTuning(base:EnemyTuning,memory:CommanderMemory|undefined,officer?:number):EnemyTuning{
 const p=memory?.officers[officer===undefined?'staff':String(officer)];if(!p?.battles)return base
 const strength=(n:number)=>Math.min(1,n/Math.max(3,p.battles))
 const rear=strength(p.pressure.rear),flank=strength(p.pressure.flank),concentration=strength(p.pressure.concentration),recon=strength(p.pressure.recon)
 return {...base,rearDefense:Math.min(100,base.rearDefense+Math.round(rear*20)),flankDefense:Math.min(100,base.flankDefense+Math.round(Math.max(rear,flank)*20)),concentration:Math.min(220,base.concentration+Math.round(concentration*25)),caution:Math.min(100,base.caution+Math.round(rear*12)),recon:Math.min(100,base.recon+Math.round(recon*20)),reservePercent:Math.min(50,base.reservePercent+Math.round(rear*10))}
}
/** Replay/online configuration needs learned weights, not private report text. */
export function operationalMemory(memory:CommanderMemory|undefined):CommanderMemory|undefined{
 if(!memory)return undefined
 return {...memory,studiedLessons:undefined,officers:Object.fromEntries(Object.entries(memory.officers).map(([id,p])=>[id,{...p,recent:[]}]))}
}
