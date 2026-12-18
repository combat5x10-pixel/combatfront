import { LESSON_CONFIG, isLessonRule, normalizeLessonMemory, normalizeLessonSnapshot, updateLessonStrengths, worstMarks, type LessonEvent, type LessonMark, type LessonMemory, type LessonRule, type LessonSnapshot } from '../../../shared/ai-lessons.mjs'
import type { BattleRecord, ReplayRecording } from '../../types'
import { analyzeBattlePhases } from '../battlePhases'
import { reviewDoctrine, type DoctrineFinding, type DoctrineLine, type DoctrineReview } from './detectors'

/**
 * Lessons of an AI commander (lessonRules:1, owner feedback of 17 December 2026):
 * «the AI must draw conclusions and not repeat its mistakes».
 *
 * After a battle with an AI commander the doctrinal review of the player's
 * report is read for the AI side (`side: 'enemy'`). Every rule the AI violated
 * becomes a lesson whose strength grows (shared/ai-lessons.mjs); kept rules let
 * it decay slowly. The strengths are given to the next battle's controller
 * (mechanic1/lessons.ts) and switch on the corrective behaviours of the
 * doctrine layer. All functions here are pure: storage is the caller's.
 */
export type { LessonMemory, LessonSnapshot, LessonRule }

/** The AI side's findings with a corrective behaviour, from the player's report review. */
export function aiFindings(review: Pick<DoctrineReview, 'findings'> | null | undefined): DoctrineFinding[] {
  return (review?.findings ?? []).filter(f => f.side === 'enemy' && isLessonRule(f.rule))
}

/** Full review (all findings, not the 8 shown in the report) of a recorded battle; null without frames. */
export function fullDoctrineReview(recording: ReplayRecording, record: BattleRecord): DoctrineReview | null {
  if (!recording.frames?.length) return null
  const phases = analyzeBattlePhases(recording, record)
  return phases ? reviewDoctrine(recording, record, phases, { all: true }) : null
}

/** The worst finding of each rule (the one that decides the lesson). */
function worstByRule(findings: DoctrineFinding[]): Map<LessonRule, DoctrineFinding> {
  const marks = worstMarks(findings), out = new Map<LessonRule, DoctrineFinding>()
  for (const f of findings) {
    const rule = f.rule as LessonRule
    if (marks[rule] !== f.mark || out.has(rule)) continue
    out.set(rule, f)
  }
  return out
}

/**
 * Learn from one reviewed battle. Idempotent per battle id: a battle already in
 * the memory changes nothing. `before` is the snapshot the battle's controller
 * was created with (recorded in the battle); the memory's current strengths are
 * the base of the update, so lessons of battles played in between are kept.
 */
export function learnFromReview(memory: LessonMemory | undefined, battle: { id: string; at: number; review: Pick<DoctrineReview, 'findings'>; before?: LessonSnapshot }): { memory: LessonMemory; before: LessonSnapshot; after: LessonSnapshot; learned: boolean } {
  const current = normalizeLessonMemory(memory)
  const known = current.battles.find(b => b.id === battle.id)
  if (known) return { memory: current, before: known.before, after: known.after, learned: false }
  const findings = aiFindings(battle.review), worst = worstByRule(findings)
  const marks = Object.fromEntries([...worst].map(([rule, f]) => [rule, f.mark])) as Partial<Record<LessonRule, LessonMark>>
  const base = current.strengths, after = updateLessonStrengths(base, marks)
  const before = normalizeLessonSnapshot(battle.before ?? base)
  const events: LessonEvent[] = [...worst].filter(([rule, f]) => f.mark.startsWith('violated') || (base[rule] ?? 0) > 0).map(([rule, f]) => ({
    battle: battle.id, at: battle.at, rule, mark: f.mark, seconds: f.seconds, text: f.text.slice(0, 600),
    ...(f.why ? { why: f.why.slice(0, 16).map(v => typeof v === 'string' ? v.slice(0, 200) : v) as DoctrineLine } : {}),
    ...(f.cells?.length ? { cells: f.cells.slice(0, 8) } : {}),
    before: before[rule] ?? 0, after: after[rule] ?? 0,
  }))
  const next: LessonMemory = {
    ...current, seq: current.seq + 1, updatedAt: Math.max(current.updatedAt, battle.at), strengths: after,
    history: [...current.history, ...events].slice(-LESSON_CONFIG.history),
    battles: [...current.battles, { id: battle.id, at: battle.at, before, after }].slice(-LESSON_CONFIG.battles),
  }
  return { memory: next, before, after, learned: true }
}

/** Between two copies (device, server) the one with more learned battles wins; ties keep the newer. */
export function newerLessonMemory(a: LessonMemory | undefined | null, b: LessonMemory | undefined | null): LessonMemory | undefined {
  const x = a ? normalizeLessonMemory(a) : undefined, y = b ? normalizeLessonMemory(b) : undefined
  if (!x) return y
  if (!y) return x
  return y.seq > x.seq || y.seq === x.seq && y.updatedAt > x.updatedAt ? y : x
}

// ---- Report («Выводы ИИ-комбата») -------------------------------------------------
/** Russian source texts; translations are rows of src/i18n/catalogs/ai-lessons.json. */
export const AI_LESSON_TEXT: Readonly<Record<LessonRule, { short: string; next: string }>> = {
  'P2.1': { short: 'посты в укрытии', next: 'В следующем бою учебный комбат будет ставить посты на клетки с укрытием и до контакта переводить посты из открытого поля в соседнее укрытие.' },
  'P3.1': { short: 'охранение на трёх направлениях', next: 'В следующем бою учебный комбат до первого контакта выставит охранение впереди баз на всех трёх направлениях.' },
  'P3.2': { short: 'раннее обнаружение', next: 'В следующем бою учебный комбат выдвинет посты охранения ближе к середине поля, чтобы заметить колонны раньше.' },
  'P4.1': { short: 'взаимная поддержка постов', next: 'В следующем бою учебный комбат будет ставить рядом с одиночным передовым постом второй пост в пределах огня соседа.' },
  'P4.2': { short: 'оборона в глубину', next: 'В следующем бою учебный комбат поставит пост в глубине, если все его посты на своей половине стоят в одну линию.' },
  'P5.1': { short: 'не ставить пост рядом с противником', next: 'В следующем бою учебный комбат не будет ставить новый пост в пределах трёх клеток от замеченной группы противника: пост встанет дальше от неё, вольётся в готовый пост или атакует саму группу.' },
  'P5.3': { short: 'посты на укреплениях', next: 'В следующем бою учебный комбат будет держать посты на окопанных клетках до контакта и не снимать их без угрозы.' },
  'P6.1': { short: 'базы не простаивают', next: 'В следующем бою учебный комбат будет выводить избыток полной базы в поле, а не держать её на 40 бойцах.' },
  'P6.2': { short: 'к орудию — по расчёту гонки', next: 'В следующем бою учебный комбат пойдёт к орудию противника только тогда, когда расчёт покажет, что группа захватит его раньше, чем подойдут спасатели; иначе сначала скуёт их или соберёт группу сильнее.' },
  'P7.1': { short: 'не больше двух направлений', next: 'В следующем бою учебный комбат будет наступать не больше чем на двух направлениях.' },
  'P7.2': { short: 'меньше слияний', next: 'В следующем бою учебный комбат будет реже сливать группы и сохранит больше огневых позиций.' },
  'P8.1': { short: 'сначала по орудию', next: 'В следующем бою учебный комбат первым выстрелом ударит по замеченному орудию противника.' },
  'P8.2': { short: 'огонь только по замеченному', next: 'В следующем бою учебный комбат будет стрелять только по клеткам, где противник замечен.' },
  'P9.1': { short: 'не атаковать в лоб', next: 'В следующем бою учебный комбат не пойдёт в лоб на укрытую или укреплённую оборону без явного перевеса.' },
  'P9.2': { short: 'сковать перед броском', next: 'В следующем бою учебный комбат сначала скуёт свободные группы противника и лишь потом бросится к орудию.' },
  'P10.1': { short: 'резерв до контакта', next: 'В следующем бою учебный комбат сохранит на базах резерв до первого контакта.' },
  'P10.2': { short: 'не вводить резерв по частям', next: 'В следующем бою учебный комбат не будет посылать из баз малые группы по одной: резерв пойдёт одним пакетом.' },
  'P11.1': { short: 'не подпитывать отбитую атаку', next: 'В следующем бою учебный комбат после отбитой атаки не будет посылать на это направление новые малые группы.' },
  'P11.2': { short: 'ответный удар', next: 'В следующем бою учебный комбат в течение минуты ответит продвижением на направлении, где отбил атаку противника.' },
  'P12.1': { short: 'скрытные передовые посты', next: 'В следующем бою учебный комбат будет выставлять малые передовые посты скрытно.' },
  'P13.1': { short: 'выполнимые приказы', next: 'В следующем бою учебный комбат после отклонённого приказа не будет пытаться отдать следующие в том же решении.' },
  'P13.2': { short: 'посты на связи', next: 'В следующем бою учебный комбат будет ставить новые посты только там, где у них будет связь с базой.' },
  'P14.1': { short: 'охрана орудия', next: 'В следующем бою учебный комбат будет держать рядом со своим орудием пост охраны.' },
  'P14.2': { short: 'смена позиции орудия', next: 'В следующем бою учебный комбат сменит позицию орудия сразу после разрыва рядом с ним.' },
}
export type AiLessonKind = 'repeated' | 'learned' | 'kept'
export interface AiLessonItem {
  rule: LessonRule
  principle: string
  /** repeated: the mistake recurred despite the lesson; learned: a new lesson; kept: the lesson worked, the rule was kept. */
  kind: AiLessonKind
  mark: DoctrineFinding['mark']
  seconds: number
  cells?: string[]
  /** Measured fact (Russian, the report's evidence text). */
  fact: string
  why?: DoctrineLine
  /** What the AI does differently next battle (Russian). */
  next: string
  before: number
  after: number
}

/**
 * Items of «Выводы ИИ-комбата» for a report: for each AI rule of this battle,
 * the mistake (rule, moment, measured fact) and what changes next battle, or a
 * kept lesson. `before` is the battle's recorded lesson snapshot, `after` the
 * strengths after learning from it.
 */
export function aiLessonsForReport(review: Pick<DoctrineReview, 'findings'> | null | undefined, before: LessonSnapshot | undefined, after: LessonSnapshot | undefined): AiLessonItem[] {
  const b = normalizeLessonSnapshot(before), a = normalizeLessonSnapshot(after), items: AiLessonItem[] = []
  for (const [rule, f] of worstByRule(aiFindings(review))) {
    const s0 = b[rule] ?? 0, s1 = a[rule] ?? 0, violated = f.mark.startsWith('violated')
    if (!violated && s0 <= 0) continue
    items.push({ rule, principle: f.principle, kind: violated ? (s0 > 0 ? 'repeated' : 'learned') : 'kept', mark: f.mark, seconds: f.seconds,
      ...(f.cells?.length ? { cells: f.cells.slice(0, 4) } : {}), fact: f.text, ...(f.why ? { why: f.why } : {}), next: AI_LESSON_TEXT[rule].next, before: s0, after: s1 })
  }
  const order: AiLessonKind[] = ['repeated', 'learned', 'kept']
  return items.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind) || x.seconds - y.seconds)
}

/** Report items rebuilt from the stored memory when the full recording is not at hand. */
export function aiLessonsFromMemory(memory: LessonMemory | undefined, battleId: string): AiLessonItem[] | null {
  const m = memory ? normalizeLessonMemory(memory) : undefined, battle = m?.battles.find(b => b.id === battleId)
  if (!m || !battle) return null
  const findings = m.history.filter(e => e.battle === battleId).map(e => ({ rule: e.rule, principle: e.rule.split('.')[0], side: 'enemy', mark: e.mark, seconds: e.seconds, impact: 0, text: e.text, ...(e.why ? { why: e.why as DoctrineLine } : {}), ...(e.cells ? { cells: e.cells } : {}), phase: 'start' } as DoctrineFinding))
  return aiLessonsForReport({ findings }, battle.before, battle.after)
}

// ---- Exceptions (lessonRules:2) -------------------------------------------------------
/** An order that broke a learned lesson in a sudden situation outside doctrinal
 * events (aiIntent.exceptions): a candidate for a future doctrinal principle. */
export interface AiExceptionItem {
  seconds: number
  rule: LessonRule
  situation: AiExceptionRecord['situation']
  cells: string[]
  outcome: 'held' | 'lost' | 'unknown'
}
export interface AiExceptionRecord { t: number; rule: LessonRule; situation: 'gun-capture'; cells: Array<{ col: number; row: number }>; outcome?: 'held' | 'lost' }
/** Russian source texts; translations are rows of src/i18n/catalogs/ai-lessons.json. */
export const AI_EXCEPTION_TEXT = {
  heading: 'Исключения из уроков',
  situation: { 'gun-capture': 'Внезапная ситуация: противник у своего орудия, захват ожидался в считанные секунды.' },
  broken: 'Нарушен урок:',
  outcome: { held: 'Исход: орудие удержано.', lost: 'Исход: орудие потеряно.', unknown: 'Исход: бой закончился раньше, чем стал ясен.' },
  candidate: 'Кандидат в новый доктринальный принцип: как действовать, когда противник уже у орудия.',
} as const
const exceptionCell = (c: { col: number; row: number }) => `${String.fromCharCode(65 + Math.max(0, Math.min(9, c.col)))}${Math.max(0, Math.min(19, c.row)) + 1}`
/**
 * Items of the exceptions block of «Выводы ИИ-комбата»: every lesson the AI side
 * broke in an emergency, oldest first, one per rule and moment. `gunLost` (the
 * AI side lost its gun) settles exceptions recorded too late for their 20 s outcome.
 */
export function aiExceptionsForReport(intent: { exceptions?: ReadonlyArray<AiExceptionRecord> } | null | undefined, gunLost?: boolean): AiExceptionItem[] {
  return (intent?.exceptions ?? []).filter(e => isLessonRule(e.rule) && e.situation === 'gun-capture' && Number.isFinite(e.t))
    .map(e => ({ seconds: e.t, rule: e.rule, situation: e.situation, cells: (e.cells ?? []).slice(0, 2).map(exceptionCell),
      outcome: e.outcome ?? (gunLost === undefined ? 'unknown' as const : gunLost ? 'lost' as const : 'held' as const) }))
    .sort((a, b) => a.seconds - b.seconds || a.rule.localeCompare(b.rule))
}

/** Concise pre-battle line: «Учебный комбат учёл уроки: …» (strongest first, at most four). */
export function aiLessonsBriefing(lessons: LessonSnapshot | undefined): string | null {
  const list = Object.entries(normalizeLessonSnapshot(lessons)).filter(([, s]) => s >= .3).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 4)
  return list.length ? `Учебный комбат учёл уроки: ${list.map(([rule]) => AI_LESSON_TEXT[rule as LessonRule].short).join(', ')}.` : null
}
