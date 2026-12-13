import type { BattleRecord, ReplayRecording } from '../types'
import type { StaffFact } from './battleStaffAnalysis'
import type { BattleInvestigation } from './battleInvestigation'

export interface StaffExperienceEntry {
  id: string
  context: string
  finishedAt: number
  outcome: BattleRecord['outcome']
  ownLosses: number
  enemyLosses: number
  facts: StaffFact[]
  mechanisms?: Array<{mechanism:string;status:'supported'|'contradicted'|'insufficient';favorable:boolean|null}>
}
export const EXPERIENCE_REVISION = 4
export function experienceContext(recording: ReplayRecording, record: BattleRecord): string {
  return [EXPERIENCE_REVISION, recording.mapId, recording.mapRevision ?? 'unknown', recording.rulesRevision ?? 'unknown', record.side,
    record.mode ?? 'online', record.mode === 'training' ? record.difficulty ?? 'unknown' : 'human'].join(':')
}
export function experienceEntry(recording: ReplayRecording, record: BattleRecord, facts: StaffFact[], investigation?:BattleInvestigation): StaffExperienceEntry | null {
  const first = recording.frames[0], last = recording.frames.at(-1)
  if (!first || !last || first.seconds > 1 || last.seconds < record.durationSeconds - 1 || recording.recoveredFromSeconds != null) return null
  return { id: record.id, context: experienceContext(recording, record), finishedAt: record.finishedAt, outcome: record.outcome,
    ownLosses: record.ownLosses, enemyLosses: record.enemyLosses, facts: facts.slice(0, 4),
    ...(investigation?{mechanisms:investigation.hypotheses.map(h=>({mechanism:h.mechanism,status:h.status,favorable:'favorable' in h&&typeof h.favorable==='boolean'?h.favorable:null}))}:{}) }
}
export function mergeExperience(entries: StaffExperienceEntry[], entry: StaffExperienceEntry): StaffExperienceEntry[] {
  // Updating a replay/report replaces its derived entry, never counts it twice.
  return [...entries.filter(e => e.id !== entry.id || e.context !== entry.context), entry].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, 250)
}
export function experienceFindings(entries: StaffExperienceEntry[], current: StaffExperienceEntry): string[] {
  const previous = entries.filter(e => e.id !== current.id && e.context === current.context && e.finishedAt < current.finishedAt).slice(0, 50)
  if (!previous.length) return []
  const lines = [`Сопоставлены ${previous.length} предыдущих боёв на этой карте с той же стороной, режимом и сложностью. Побед — ${previous.filter(e => e.outcome === 'victory').length}.`]
  const analyzed=previous.filter(e=>Array.isArray(e.mechanisms))
  if(!analyzed.length){lines.push('Предыдущие записи ещё не разобраны новым причинным анализом. Общий размен и выход к артиллерии не считаются доказательствами повторяющегося приёма.');return lines}
  const seen=new Set<string>()
  for (const mechanism of current.mechanisms??[]) {
    if (mechanism.status!=='supported'||mechanism.favorable===null||seen.has(mechanism.mechanism)) continue
    seen.add(mechanism.mechanism)
    const matches = analyzed.filter(e => e.mechanisms?.some(m => m.mechanism===mechanism.mechanism&&m.status==='supported'&&m.favorable===mechanism.favorable))
    if (matches.length < 2) continue
    const labels:Record<string,string>={'concentration':'сосредоточение ударной группы','uncovered-approach':'выбор слабо прикрытого направления','blocked-concentration':'остановка сосредоточенной атакующей группы','artillery-preparation':'артиллерийская подготовка продвижения','withdrawal':'отход с сохранением сил','lateral-disengagement':'выход из контакта поперёк фронта','concentrated-breakthrough':'сосредоточение сил и развитие прорыва','flank':'фланговое действие','flank-bypass':'обход обороны','disengagement':'выход основной группы из контакта','advancing-disengagement':'продолжение продвижения после выхода из контакта','unsupported-attack':'атака без достаточной поддержки','weak-cover':'недостаточное прикрытие направления'}
    const wins=matches.filter(e=>e.outcome==='victory').length
    const others=analyzed.filter(e=>!matches.includes(e)),otherWins=others.filter(e=>e.outcome==='victory').length
    const description=labels[mechanism.mechanism]??'сопоставимый механизм манёвра'
    lines.push(`${description}: подтверждающие наблюдения есть в ${matches.length} из ${analyzed.length} разобранных записей; побед в этих боях — ${wins}, остальных исходов — ${matches.length-wins}. ${others.length?`В других разобранных боях — ${otherWins} побед из ${others.length}.`:'Сопоставимой группы других решений пока нет.'} Это наблюдаемая связь, а не доказательство причины победы.`)
    if (lines.length === 3) break
  }
  if(lines.length===1)lines.push(`Причинный анализ выполнен для ${analyzed.length} предыдущих записей. Достаточного повторения сопоставимых механизмов пока не обнаружено.`)
  return lines
}
