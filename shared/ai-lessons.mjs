// AI commander lessons (lessonRules:1, owner feedback of 17 December 2026).
// Shared by the client (learning, controller config) and the Worker (the
// optional `lessons` field of the D1 enemy profile). Pure data rules only.
//
// A lesson is a doctrine rule the AI side violated in a reviewed battle. Its
// strength 0..1 grows on «violated, costly» (more) and «violated, no harm»
// (less), and decays slowly while the AI complies. The strengths of one AI
// commander are copied into the controller config of the next battle
// (`lessons` snapshot), so a recorded battle keeps the lessons it was played
// with; changing these numbers is a new revision of the lesson rules.

/** Detector rules of src/game/doctrine/detectors.ts that have a corrective behaviour. */
export const LESSON_RULE_IDS = Object.freeze(['P2.1','P3.1','P3.2','P4.1','P4.2','P5.1','P5.3','P6.1','P6.2','P7.1','P7.2','P8.1','P8.2','P9.1','P9.2','P10.1','P10.2','P11.1','P11.2','P12.1','P13.1','P13.2','P14.1','P14.2'])
export const LESSON_CONFIG = Object.freeze({
  revision: 1,
  /** Strength added by the worst mark of a rule in one battle. */
  gain: Object.freeze({ 'violated-costly': .5, 'violated-ok': .25 }),
  /** Strength removed when the rule was kept (or a deviation was justified). */
  decay: Object.freeze({ complies: .04, 'deviation-worked': .1 }),
  cap: 1,
  /** Strengths below this are forgotten. */
  floor: .02,
  history: 40,
  battles: 30,
})
const MARK_ORDER = ['violated-costly', 'violated-ok', 'deviation-worked', 'complies']
const RULES = new Set(LESSON_RULE_IDS)
const round2 = n => Math.round(n * 100) / 100
const object = v => !!v && typeof v === 'object' && !Array.isArray(v)

export function isLessonRule(v) { return typeof v === 'string' && RULES.has(v) }

/** Known rules only, strengths rounded to 0.01 within [floor, cap]; invalid entries are dropped. */
export function normalizeLessonSnapshot(v) {
  const out = {}
  if (!object(v)) return out
  for (const rule of LESSON_RULE_IDS) {
    const s = v[rule]
    if (typeof s !== 'number' || !Number.isFinite(s)) continue
    const r = round2(Math.min(LESSON_CONFIG.cap, Math.max(0, s)))
    if (r >= LESSON_CONFIG.floor) out[rule] = r
  }
  return out
}

/** The worst mark of every rule among the AI side's findings of one battle. */
export function worstMarks(findings) {
  const marks = {}
  for (const f of Array.isArray(findings) ? findings : []) {
    if (!f || !isLessonRule(f.rule) || !MARK_ORDER.includes(f.mark)) continue
    const prev = marks[f.rule]
    if (!prev || MARK_ORDER.indexOf(f.mark) < MARK_ORDER.indexOf(prev)) marks[f.rule] = f.mark
  }
  return marks
}

/** Lesson update math: rules absent from the battle keep their strength. */
export function updateLessonStrengths(before, marks) {
  const next = normalizeLessonSnapshot(before)
  for (const [rule, mark] of Object.entries(marks ?? {})) {
    if (!isLessonRule(rule)) continue
    const s = next[rule] ?? 0
    const value = mark in LESSON_CONFIG.gain ? Math.min(LESSON_CONFIG.cap, s + LESSON_CONFIG.gain[mark])
      : mark in LESSON_CONFIG.decay ? Math.max(0, s - LESSON_CONFIG.decay[mark]) : s
    const r = round2(value)
    if (r >= LESSON_CONFIG.floor) next[rule] = r; else delete next[rule]
  }
  return next
}

const okLine = v => Array.isArray(v) && v.length >= 1 && v.length <= 16 && typeof v[0] === 'string' && v[0].length <= 40
  && v.every((x, i) => i === 0 || (typeof x === 'string' && x.length <= 200) || (typeof x === 'number' && Number.isFinite(x)))
const okText = (v, max) => typeof v === 'string' && v.length <= max
const okId = v => typeof v === 'string' && v.length >= 1 && v.length <= 120
const okEvent = e => object(e) && okId(e.battle) && Number.isFinite(e.at) && e.at >= 0 && isLessonRule(e.rule) && MARK_ORDER.includes(e.mark)
  && Number.isFinite(e.seconds) && e.seconds >= 0 && okText(e.text ?? '', 600) && (e.why === undefined || okLine(e.why))
  && (e.cells === undefined || Array.isArray(e.cells) && e.cells.length <= 8 && e.cells.every(c => okText(c, 4)))
  && Number.isFinite(e.before) && Number.isFinite(e.after)
const okBattle = b => object(b) && okId(b.id) && Number.isFinite(b.at) && b.at >= 0 && object(b.before) && object(b.after)

/** Persistent lesson memory of one AI commander. */
export function normalizeLessonMemory(v, commander = 'training') {
  const m = object(v) ? v : {}
  return {
    revision: 1,
    commander: okId(m.commander) ? m.commander : commander,
    seq: Number.isSafeInteger(m.seq) && m.seq >= 0 ? m.seq : 0,
    updatedAt: Number.isFinite(m.updatedAt) && m.updatedAt >= 0 ? m.updatedAt : 0,
    strengths: normalizeLessonSnapshot(m.strengths),
    history: (Array.isArray(m.history) ? m.history : []).filter(okEvent).slice(-LESSON_CONFIG.history).map(e => ({ ...e, ...(e.cells ? { cells: [...e.cells] } : {}), ...(e.why ? { why: [...e.why] } : {}) })),
    battles: (Array.isArray(m.battles) ? m.battles : []).filter(okBattle).slice(-LESSON_CONFIG.battles).map(b => ({ id: b.id, at: b.at, before: normalizeLessonSnapshot(b.before), after: normalizeLessonSnapshot(b.after) })),
  }
}
/** Strict shape check for the server (the client always normalizes first). */
export function validLessonMemory(v) {
  if (!object(v) || v.revision !== 1 || JSON.stringify(v).length > 64000) return false
  const n = normalizeLessonMemory(v)
  return n.commander === v.commander && n.seq === v.seq && Array.isArray(v.history) && n.history.length === v.history.length
    && Array.isArray(v.battles) && n.battles.length === v.battles.length && JSON.stringify(n.strengths) === JSON.stringify(normalizeLessonSnapshot(v.strengths))
}
