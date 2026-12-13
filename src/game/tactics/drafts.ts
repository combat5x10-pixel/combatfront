import {CONDITIONS,ACTIONS} from './domain'
import type { TacticalPlan, TacticalCommander, TacticalMode } from './domain'

export interface TacticDraftContext { owner: string; commander: TacticalCommander; mode: TacticalMode; map: string }
export interface TacticDraft {
  revision: 1
  base: string
  plan: TacticalPlan
  inheritedBase?: { id: string; version: number }
  updatedAt: number
}
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
// Session fallback preserves navigation even when private-mode/quota blocks disk.
const volatileDrafts=new Map<string,TacticDraft>()
const key = (c: TacticDraftContext) => 'combat:tactic-draft:1:' + [c.owner,c.commander,c.mode,c.map].map(encodeURIComponent).join(':')
export function tacticBaseFingerprint(p: TacticalPlan): string {
  return JSON.stringify([p.id,p.version,p.mapId,p.name,p.intent,p.branches,Object.entries(p.settings).sort(([a],[b])=>a.localeCompare(b))])
}
function storage(): StoragePort | undefined { try { return globalThis.localStorage } catch { return undefined } }
export function readTacticDraft(context:TacticDraftContext, port=storage()):TacticDraft|undefined {
  try {
    const memory=volatileDrafts.get(key(context));let raw:string|null|undefined;try{raw=port?.getItem(key(context))}catch{};if(memory&&(!raw||memory.updatedAt>=(JSON.parse(raw)?.updatedAt??0)))return structuredClone(memory);if(!raw||raw.length>200_000)return
    const d=JSON.parse(raw) as TacticDraft,p=d?.plan
    if(d.revision!==1||typeof d.base!=='string'||!Number.isFinite(d.updatedAt)||!p||p.commander!==context.commander||p.mode!==context.mode||p.mapId!==context.map||typeof p.name!=='string'||typeof p.intent!=='string'||!Array.isArray(p.branches)||p.branches.length<1||p.branches.length>24||!p.settings||typeof p.settings!=='object')return
    if(p.revision!==1||typeof p.id!=='string'||!Number.isInteger(p.version)||p.branches.some(b=>!b||typeof b.id!=='string'||typeof b.name!=='string'||!Object.hasOwn(CONDITIONS,b.when)||!Object.hasOwn(ACTIONS,b.action)||!['axis','depth','percent','after','cooldown','threshold'].every(k=>Number.isFinite(b[k as keyof typeof b]))||!['continue','alternate'].includes(b.fallback))||Array.isArray(p.settings)||Object.values(p.settings).some(v=>typeof v!=='number'||!Number.isFinite(v)))return
    if(d.inheritedBase&&(typeof d.inheritedBase.id!=='string'||!Number.isInteger(d.inheritedBase.version)))return
    return d
  } catch { return }
}
export function writeTacticDraft(context:TacticDraftContext,draft:TacticDraft,port=storage()):boolean {
  try { const raw=JSON.stringify(draft);if(raw.length>200_000)return false;if(!port){volatileDrafts.set(key(context),structuredClone(draft));return false}try{port.setItem(key(context),raw);volatileDrafts.delete(key(context));return true}catch{volatileDrafts.set(key(context),structuredClone(draft));return false} } catch { return false }
}
export function removeTacticDraft(context:TacticDraftContext,port=storage()):boolean {
  volatileDrafts.delete(key(context))
  try { if(!port)return false;port.removeItem(key(context));return true } catch { return false }
}
export function tacticDraftConflicts(draft:TacticDraft,current:TacticalPlan):boolean { return draft.base!==tacticBaseFingerprint(current) }
