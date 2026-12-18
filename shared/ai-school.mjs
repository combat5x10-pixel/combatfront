// The Academy's shared «school» of AI commander lessons (owner decision of
// 18 December 2026): a lesson learned by any AI commander propagates through
// the Academy to every AI commander, and the Academy answers for its quality.
// Pure data rules shared by the Worker (storage, checks) and the client (merge,
// report). Storage and simulation are the callers'.
//
// Flow: evidence (the AI side's marks of a reviewed battle; server-verified
// battles weigh 1, client-reported training battles 0.5) → candidate (enough
// pressure from at least two battles) → Academy check (paired seeds, lesson on
// vs off, src/game/academy/school-check.ts) → adopted (school lesson, a new
// school revision), trial (score not worse but violations did not drop; may be
// re-checked after new evidence) or rejected (score worse).
//
// Merge rule of one AI commander's controller snapshot:
//   strength(rule) = max(school(rule), personal(rule))
// The school is the shared floor; the commander's own lessons and doctrine
// style (defense-in-depth / active defense / offensive / deceptive) stay on top.
import { LESSON_CONFIG, LESSON_RULE_IDS, isLessonRule, normalizeLessonSnapshot, updateLessonStrengths } from './ai-lessons.mjs'

export const AI_SCHOOL_REVISION = 1
/** Verification rules of matches whose AI controllers carry the lesson
 * snapshot (school + personal) and the doctrine markers. Matches without it
 * re-simulate exactly as before. */
export const AI_SCHOOL_MATCH_RULES = 'ai-school:1'
export const AI_SCHOOL_CONFIG = Object.freeze({
  /** Weight of one battle's evidence by its source. */
  weight: Object.freeze({ server: 1, client: .5 }),
  /** Evidence pressure that nominates a rule for an Academy check. */
  nominate: 1,
  /** Distinct battles a candidate needs. */
  minBattles: 2,
  /** Client-reported battles accepted per account and UTC day. */
  clientDaily: 24,
  /** Paired seeds of one check (each pair: lesson on and off). */
  pairs: 4,
  /** Game seconds of one check battle (Worker CPU bound; see school-check.ts). */
  horizonSeconds: 120,
  /** «Not worse»: mean score with the lesson ≥ mean without − tolerance. */
  scoreTolerance: 0,
  /** New pressure after a trial or rejection before the rule is checked again. */
  retryPressure: 1,
  maxAttempts: 3,
  /** Survey battles (server evidence between Academy commanders) per UTC day. */
  surveysPerDay: 6,
  history: 60,
  commanders: 8,
})
const MARKS = ['violated-costly', 'violated-ok', 'deviation-worked', 'complies']
const STATES = ['queued', 'checking', 'trial', 'rejected']
const round2 = n => Math.round(n * 100) / 100
const round3 = n => Math.round(n * 1000) / 1000
const object = v => !!v && typeof v === 'object' && !Array.isArray(v)
const finite = (v, min = 0) => typeof v === 'number' && Number.isFinite(v) && v >= min
const okId = v => typeof v === 'string' && v.length >= 1 && v.length <= 120

export const isSchoolMark = v => MARKS.includes(v)
/** Known rules with known marks only; anything else is dropped. */
export function normalizeSchoolMarks(v) {
  const out = {}
  if (!object(v)) return out
  for (const rule of LESSON_RULE_IDS) if (isSchoolMark(v[rule])) out[rule] = v[rule]
  return out
}
/** Strict check of client-reported marks: every key a known rule, every value a known mark. */
export function validSchoolMarks(v) {
  return object(v) && Object.keys(v).length <= LESSON_RULE_IDS.length && Object.entries(v).every(([rule, mark]) => isLessonRule(rule) && isSchoolMark(mark))
}

function normalizeCheckSummary(v) {
  if (!object(v)) return undefined
  const keys = ['scoreOn', 'scoreOff', 'violationsOn', 'violationsOff', 'strength']
  if (!Number.isSafeInteger(v.pairs) || v.pairs < 0 || !keys.every(k => finite(v[k])) || !finite(v.at)) return undefined
  return { pairs: v.pairs, scoreOn: round3(v.scoreOn), scoreOff: round3(v.scoreOff), violationsOn: round3(v.violationsOn), violationsOff: round3(v.violationsOff), strength: round2(Math.min(1, v.strength)), at: v.at }
}
function normalizeEvidence(v) {
  if (!object(v)) return undefined
  const counts = ['battles', 'costly', 'ok', 'complies', 'worked', 'server', 'client']
  if (!finite(v.pressure) || !counts.every(k => Number.isSafeInteger(v[k]) && v[k] >= 0) || !finite(v.lastAt)) return undefined
  return { pressure: round2(v.pressure), ...Object.fromEntries(counts.map(k => [k, v[k]])), commanders: (Array.isArray(v.commanders) ? v.commanders : []).filter(okId).slice(-AI_SCHOOL_CONFIG.commanders), lastAt: v.lastAt }
}
function normalizeLesson(v) {
  if (!object(v) || !finite(v.strength) || v.strength < LESSON_CONFIG.floor || !finite(v.adoptedAt) || !Number.isSafeInteger(v.adoptedRevision) || v.adoptedRevision < 1) return undefined
  const check = normalizeCheckSummary(v.check)
  return { strength: round2(Math.min(LESSON_CONFIG.cap, v.strength)), adoptedAt: v.adoptedAt, adoptedRevision: v.adoptedRevision, ...(check ? { check } : {}), ...(normalizeEvidence(v.evidence) ? { evidence: normalizeEvidence(v.evidence) } : {}) }
}
function normalizeCandidate(v) {
  if (!object(v) || !STATES.includes(v.state) || !finite(v.since) || !Number.isSafeInteger(v.attempts) || v.attempts < 0) return undefined
  const check = normalizeCheckSummary(v.check)
  return { state: v.state, since: v.since, attempts: v.attempts, ...(finite(v.decidedAt) ? { decidedAt: v.decidedAt } : {}), ...(finite(v.decidedPressure) ? { decidedPressure: round2(v.decidedPressure) } : {}), ...(check ? { check } : {}) }
}
const okHistory = h => object(h) && Number.isSafeInteger(h.revision) && h.revision >= 0 && finite(h.at) && isLessonRule(h.rule) && ['nominated', 'adopted', 'trial', 'rejected'].includes(h.decision)
function normalizePersonal(v) {
  const out = {}
  if (!object(v)) return out
  for (const [id, p] of Object.entries(v).slice(0, 32)) {
    if (!okId(id) || !object(p) || !Number.isSafeInteger(p.seq) || p.seq < 0 || !finite(p.updatedAt)) continue
    out[id] = { strengths: normalizeLessonSnapshot(p.strengths), seq: p.seq, updatedAt: p.updatedAt }
  }
  return out
}

/** The school of one Academy (one account). `version` counts adoptions: a new school revision. */
export function emptySchool() {
  return { revision: 1, version: 0, updatedAt: 0, lessons: {}, candidates: {}, evidence: {}, personal: {}, history: [], surveys: { day: 0, count: 0 } }
}
export function normalizeSchool(v) {
  const s = object(v) ? v : {}
  const out = emptySchool()
  out.version = Number.isSafeInteger(s.version) && s.version >= 0 ? s.version : 0
  out.updatedAt = finite(s.updatedAt) ? s.updatedAt : 0
  for (const rule of LESSON_RULE_IDS) {
    const lesson = normalizeLesson(s.lessons?.[rule]); if (lesson) out.lessons[rule] = lesson
    const cand = normalizeCandidate(s.candidates?.[rule]); if (cand && !lesson) out.candidates[rule] = cand
    const ev = normalizeEvidence(s.evidence?.[rule]); if (ev) out.evidence[rule] = ev
  }
  out.personal = normalizePersonal(s.personal)
  out.history = (Array.isArray(s.history) ? s.history : []).filter(okHistory).slice(-AI_SCHOOL_CONFIG.history).map(h => ({ revision: h.revision, at: h.at, rule: h.rule, decision: h.decision, ...(finite(h.strength) ? { strength: round2(h.strength) } : {}), ...(normalizeCheckSummary(h.check) ? { check: normalizeCheckSummary(h.check) } : {}) }))
  if (object(s.surveys) && Number.isSafeInteger(s.surveys.day) && Number.isSafeInteger(s.surveys.count)) out.surveys = { day: Math.max(0, s.surveys.day), count: Math.max(0, s.surveys.count) }
  if (object(s.active)) out.active = structuredClone(s.active)
  return out
}

/** Adopted school lessons as a controller snapshot. */
export function schoolSnapshot(school) {
  const out = {}
  for (const [rule, lesson] of Object.entries(school?.lessons ?? {})) if (isLessonRule(rule) && finite(lesson?.strength)) out[rule] = lesson.strength
  return normalizeLessonSnapshot(out)
}
/** Merge rule: strength = max(school, personal) per rule. */
export function mergeLessonLayers(school, personal) {
  const a = normalizeLessonSnapshot(school), b = normalizeLessonSnapshot(personal), out = {}
  for (const rule of LESSON_RULE_IDS) { const s = Math.max(a[rule] ?? 0, b[rule] ?? 0); if (s > 0) out[rule] = s }
  return normalizeLessonSnapshot(out)
}
/** Controller snapshot of one AI commander: the school floor and its personal lessons. */
export function commanderLessons(school, commander) {
  return mergeLessonLayers(schoolSnapshot(school), school?.personal?.[commander]?.strengths)
}
/** Strength proposed for a candidate: half its evidence pressure, within 0.5..1. */
export const proposedStrength = pressure => round2(Math.max(.5, Math.min(LESSON_CONFIG.cap, (pressure ?? 0) / 2)))

const utcDay = at => Math.floor(at / 86400000)
/**
 * Record the AI side's worst marks of one reviewed battle. Idempotency per
 * battle id is the storage's (the evidence table's key). Pressure grows with
 * violations and shrinks slowly with kept rules; a rule that reaches the
 * threshold over at least two battles becomes a candidate for an Academy check.
 */
export function recordSchoolEvidence(input, { commander, source, at, marks }) {
  const school = normalizeSchool(input), w = AI_SCHOOL_CONFIG.weight[source]
  if (!w || !okId(commander) || !finite(at)) return { school, nominated: [] }
  const nominated = []
  for (const [rule, mark] of Object.entries(normalizeSchoolMarks(marks))) {
    const e = school.evidence[rule] ?? { pressure: 0, battles: 0, costly: 0, ok: 0, complies: 0, worked: 0, server: 0, client: 0, commanders: [], lastAt: 0 }
    const delta = mark in LESSON_CONFIG.gain ? w * LESSON_CONFIG.gain[mark] : -w * LESSON_CONFIG.decay[mark]
    e.pressure = round2(Math.max(0, e.pressure + delta)); e.battles++; e[source]++
    e[mark === 'violated-costly' ? 'costly' : mark === 'violated-ok' ? 'ok' : mark === 'complies' ? 'complies' : 'worked']++
    if (mark.startsWith('violated')) e.commanders = [...e.commanders.filter(c => c !== commander), commander].slice(-AI_SCHOOL_CONFIG.commanders)
    e.lastAt = Math.max(e.lastAt, at)
    school.evidence[rule] = e
    if (school.lessons[rule] || e.pressure < AI_SCHOOL_CONFIG.nominate || e.battles < AI_SCHOOL_CONFIG.minBattles) continue
    const c = school.candidates[rule]
    const retry = c && ['trial', 'rejected'].includes(c.state) && c.attempts < AI_SCHOOL_CONFIG.maxAttempts && e.pressure >= (c.decidedPressure ?? 0) + AI_SCHOOL_CONFIG.retryPressure
    if (c && !retry) continue
    school.candidates[rule] = { state: 'queued', since: at, attempts: c?.attempts ?? 0, ...(c?.check ? { check: c.check } : {}) }
    school.history = [...school.history, { revision: school.version, at, rule, decision: 'nominated' }].slice(-AI_SCHOOL_CONFIG.history)
    nominated.push(rule)
  }
  school.updatedAt = Math.max(school.updatedAt, at)
  return { school, nominated }
}

/** Personal lesson memory of an Academy commander from server-verified evidence
 * (the client's training commander keeps its own memory, shared/ai-lessons.mjs). */
export function learnPersonal(input, commander, marks, at) {
  const school = normalizeSchool(input)
  if (!okId(commander) || !finite(at)) return school
  const p = school.personal[commander] ?? { strengths: {}, seq: 0, updatedAt: 0 }
  school.personal[commander] = { strengths: updateLessonStrengths(p.strengths, normalizeSchoolMarks(marks)), seq: p.seq + 1, updatedAt: Math.max(p.updatedAt, at) }
  return school
}

/** The queued candidate with the most pressure (ties: rule order). */
export function nextSchoolCandidate(school) {
  return LESSON_RULE_IDS.filter(rule => school?.candidates?.[rule]?.state === 'queued')
    .sort((a, b) => (school.evidence[b]?.pressure ?? 0) - (school.evidence[a]?.pressure ?? 0) || LESSON_RULE_IDS.indexOf(a) - LESSON_RULE_IDS.indexOf(b))[0]
}

/** Adoption rule: score not worse and the violation rate drops → adopted;
 * score not worse, violations not lower → trial; score worse → rejected. */
export function decideSchoolCheck(summary) {
  if (!summary || summary.pairs < 1) return 'trial'
  if (summary.scoreOn < summary.scoreOff - AI_SCHOOL_CONFIG.scoreTolerance - 1e-9) return 'rejected'
  return summary.violationsOn < summary.violationsOff - 1e-9 ? 'adopted' : 'trial'
}

/** Apply a finished check. Adoption is a new school revision (`version`). */
export function applySchoolDecision(input, rule, summary, at) {
  const school = normalizeSchool(input), check = normalizeCheckSummary({ ...summary, at })
  if (!isLessonRule(rule) || !check) return { school, decision: null }
  const decision = decideSchoolCheck(check), prev = school.candidates[rule]
  if (decision === 'adopted') {
    school.version++
    school.lessons[rule] = { strength: check.strength, adoptedAt: at, adoptedRevision: school.version, check, ...(school.evidence[rule] ? { evidence: structuredClone(school.evidence[rule]) } : {}) }
    delete school.candidates[rule]
  } else {
    school.candidates[rule] = { state: decision, since: prev?.since ?? at, attempts: (prev?.attempts ?? 0) + 1, decidedAt: at, decidedPressure: school.evidence[rule]?.pressure ?? 0, check }
  }
  school.history = [...school.history, { revision: school.version, at, rule, decision, strength: check.strength, check }].slice(-AI_SCHOOL_CONFIG.history)
  school.updatedAt = Math.max(school.updatedAt, at)
  return { school, decision }
}

/** Survey allowance of the day (server-evidence battles while no check runs). */
export function takeSurvey(input, at) {
  const school = normalizeSchool(input), day = utcDay(at)
  const count = school.surveys.day === day ? school.surveys.count : 0
  if (count >= AI_SCHOOL_CONFIG.surveysPerDay) return { school, allowed: false }
  school.surveys = { day, count: count + 1 }
  return { school, allowed: true }
}

/** Bounded view for clients: adopted lessons with evidence, candidates under check, recent decisions. */
export function publicSchool(input) {
  const s = normalizeSchool(input)
  return { revision: 1, version: s.version, updatedAt: s.updatedAt, lessons: s.lessons, candidates: s.candidates,
    evidence: Object.fromEntries(Object.entries(s.evidence).map(([rule, e]) => [rule, { pressure: e.pressure, battles: e.battles, costly: e.costly, ok: e.ok, server: e.server, client: e.client }])),
    personal: Object.fromEntries(Object.entries(s.personal).map(([id, p]) => [id, { strengths: p.strengths, seq: p.seq }])),
    history: s.history.slice(-12), ...(s.active ? { active: { rule: s.active.rule, done: s.active.battles?.length ?? 0, total: (s.active.pairs ?? 0) * 2 } } : {}) }
}

/**
 * Origin of every lesson of a controller snapshot, for the report and the
 * Academy: `school` (adopted on a date with its check), `personal`, `both`,
 * and whether the rule is under an Academy check (`checking`).
 */
export function lessonOrigins(school, personal) {
  const s = object(school) ? school : {}, p = normalizeLessonSnapshot(personal), out = {}
  for (const rule of LESSON_RULE_IDS) {
    const adopted = s.lessons?.[rule], own = p[rule] ?? 0, cand = s.candidates?.[rule]
    if (!adopted && !own && !cand) continue
    out[rule] = { origin: adopted && own ? 'both' : adopted ? 'school' : own ? 'personal' : 'none',
      ...(adopted ? { adoptedAt: adopted.adoptedAt, schoolStrength: adopted.strength, ...(adopted.check ? { check: adopted.check } : {}), ...(adopted.evidence ? { battles: adopted.evidence.battles } : {}) } : {}),
      ...(own ? { personalStrength: own } : {}),
      ...(cand ? { candidate: cand.state } : {}) }
  }
  return out
}
