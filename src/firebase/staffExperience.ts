import { auth } from './config'
import { getTrainingRecords } from './training'
import { getCombatProfile } from './battles'
import { getReplayWithSource } from './replays'
import { analyzeBattleStaff, type StaffFact } from '../game/battleStaffAnalysis'
import { investigateBattle, type BattleInvestigation } from '../game/battleInvestigation'
import { canRunBackgroundWork } from '../game/backgroundWork'
import { experienceEntry, experienceFindings, mergeExperience, type StaffExperienceEntry } from '../game/staffExperience'
import type { BattleRecord, ReplayRecording } from '../types'

/** Rebuildable, account-scoped cache. The durable source of experience is the
 * existing battle/replay archive, not a new local-only journal. Never scan it
 * during combat; load at most one past replay at a time and discard its frames. */
export async function loadStaffExperience(recording: ReplayRecording, record: BattleRecord, facts: StaffFact[], signal: AbortSignal,
  onProgress: (lines: string[]) => void, investigation?:BattleInvestigation): Promise<void> {
  const uid = auth.currentUser?.uid
  const current = experienceEntry(recording, record, facts, investigation??investigateBattle(recording,record))
  if (!uid || !current) return
  const active = () => !signal.aborted && auth.currentUser?.uid === uid && canRunBackgroundWork()
  if (!active()) return
  const key = `combat_staff_cache:v4:${uid}`
  let entries: StaffExperienceEntry[] = []
  try {
    const cached: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(cached)) entries = cached.filter((e): e is StaffExperienceEntry => !!e && typeof e === 'object'
      && typeof e.id === 'string' && typeof e.context === 'string' && Number.isFinite(e.finishedAt)
      && (e.mechanisms===undefined || (Array.isArray(e.mechanisms) && e.mechanisms.every((m: {mechanism?:unknown;status?:unknown;favorable?:unknown})=>m&&typeof m.mechanism==='string'&&['supported','contradicted','insufficient'].includes(String(m.status))&&[true,false,null].includes(m.favorable as boolean|null))))
      && Array.isArray(e.facts) && e.facts.every((f: StaffFact) => f && ['objective','maneuver','attrition','position'].includes(f.category)
        && [true,false,null].includes(f.favorable) && (f.cell === null || (Number.isInteger(f.cell?.col) && Number.isInteger(f.cell?.row)
          && f.cell!.col >= 0 && f.cell!.col < 10 && f.cell!.row >= 0 && f.cell!.row < 20)))).slice(0, 250)
  } catch { /* A cache can be reconstructed from saved replays. */ }
  entries = mergeExperience(entries, current)
  const publish = () => {
    if (!active()) return
    try { localStorage.setItem(key, JSON.stringify(entries)) } catch { /* Derived cache is optional. */ }
    onProgress(experienceFindings(entries, current))
  }
  publish()
  const records = record.mode === 'training' ? await getTrainingRecords() : Object.values((await getCombatProfile()).records ?? {})
  if (!active()) return
  const previous = records.filter(r => r.id !== record.id && r.mapId === record.mapId && r.side === record.side
    && (r.mode ?? 'online') === (record.mode ?? 'online') && r.difficulty === record.difficulty && r.finishedAt < record.finishedAt && r.replayAvailable)
    .sort((a, b) => b.finishedAt - a.finishedAt).slice(0, 50)
  let read = 0
  for (const old of previous) {
    if (!active() || read >= 12) break
    if (entries.some(e => e.id === old.id && e.context === current.context)) continue
    read++
    const loaded = await getReplayWithSource(old.id, old.mode ?? 'online', { canContinue: active }).catch(() => null)
    if (!active()) break
    if (!loaded?.recording) continue
    const entry = experienceEntry(loaded.recording, old, [], investigateBattle(loaded.recording,old))
    if (!entry || entry.context !== current.context) continue
    // Yield between full recordings so the report remains interactive.
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    if (!active()) break
    entry.facts = analyzeBattleStaff(loaded.recording, old).facts
    entries = mergeExperience(entries, entry)
    publish()
  }
}
