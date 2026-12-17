import type { Side } from '@core/types'
import type { DoctrineFinding, DoctrineLine, DoctrineMark, DoctrineReview } from '../game/doctrine/detectors'
import type { DoctrinePhase } from '../game/doctrine/catalog'
import type { BattlePhases } from '../game/battlePhases'
import { DOCTRINE_PRINCIPLES, DOCTRINE_RULES } from '../game/doctrine/catalog'
import { LOCALE_CHANGED, t } from '../i18n'
import { translateGeneratedText } from '../i18n/messages'
import { escapeHtml as esc, formatDuration as time } from './commandUi'

/** Runtime doctrine library (src/game/doctrine/library.json, generated). It
 * holds verified examples only and is fetched lazily by report screens.
 * `title` and `link` of an example are optional (library enrichment of
 * December 2026); without them the title is the place and date that open the
 * example text, and the link is its first verified source. */
export interface DoctrineLibrary {
  revision: number
  sources: Record<string, { title: string; author: string; year: number; url: string }>
  principles: { id: string; name: string; formulation: string; source: string; examples: string[] }[]
  rules: { id: string; principle: string; title: string; formulation: string; comply: string; violate: string; counter: string; task: string; source: { key: string; note?: string }; examples: string[]
    /** One line per example: how it relates to a battle moment (library of 17 December 2026). */
    links?: Record<string, string>
    deviation: { example: string; text: string } | null }[]
  /** era: modern 2014–2026, postwar 1945–2013, classic before 1945; title: «place, year» for the collapsed toggle; link: optional reading. */
  examples: Record<string, { era: 'classic' | 'postwar' | 'modern'; year: number; title?: string; link?: string; text: string; sources: string[] }>
  /** Why/should templates of detectors revision 2. */
  explain?: Record<string, string>
}

export const DOCTRINE_MARK_LABEL: Record<DoctrineMark, string> = {
  complies: 'Соблюдено',
  'violated-costly': 'Нарушено, и это стоило дорого',
  'violated-ok': 'Нарушено без последствий',
  'deviation-worked': 'Отступление оправдалось',
}
/** Reviews the renderers understand: revision 1 (no explanations) and 2. A future revision is ignored. */
export const readableDoctrine = (review: DoctrineReview | undefined): DoctrineReview | undefined => review?.revision === 1 || review?.revision === 2 ? review : undefined
/** The replay opens at the moment the decision was measured; the window only bounds the highlighted layer. */
export const doctrineStart = (f: DoctrineFinding) => f.seconds

/** Principles present in the review, in library order, with their findings' indices. */
export function doctrineGroups(review: DoctrineReview): [string, number[]][] {
  const groups = new Map<string, number[]>()
  review.findings.forEach((f, i) => groups.set(f.principle, [...groups.get(f.principle) ?? [], i]))
  return [...groups].sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)))
}

// ---- Who did what (owner feedback of 17 December 2026) --------------------------------------
// «Вы / Противник» alone was unclear: every point names the side, its colour and
// whether it was a mistake or a sound decision.
const other = (side: Side): Side => side === 'blue' ? 'red' : 'blue'
/** Colour of the side that made the decision. */
export const findingSide = (f: Pick<DoctrineFinding, 'side'>, own: Side): Side => f.side === 'own' ? own : other(own)
const mistake = (mark: DoctrineMark) => mark === 'violated-costly' || mark === 'violated-ok'
/** Headline of a point: who, and whether it was a mistake or a sound decision. */
export const DOCTRINE_VERDICT: Record<'own' | 'enemy', Record<DoctrineMark, string>> = {
  own: { 'violated-costly': 'Ваша ошибка', 'violated-ok': 'Ваша ошибка', complies: 'Ваше верное решение', 'deviation-worked': 'Ваш оправданный риск' },
  enemy: { 'violated-costly': 'Ошибка противника', 'violated-ok': 'Ошибка противника', complies: 'Верное решение противника', 'deviation-worked': 'Оправданный риск противника' },
}
const SIDE_NAME: Record<Side, string> = { blue: 'синие', red: 'красные' }
const PHASES: [DoctrinePhase, string][] = [['start', 'Начало'], ['opening', 'Завязка'], ['turning', 'Переломы'], ['finale', 'Финал']]
export const PHASE_TITLE = Object.fromEntries(PHASES) as Record<DoctrinePhase, string>

/** Ranking weight: troops won or lost by the decision, a costly mistake first. Same scale as the detectors, without the own-side bias. */
export const findingWeight = (f: DoctrineFinding) => f.impact + (f.mark === 'violated-costly' ? 10 : f.mark === 'deviation-worked' ? 6 : f.mark === 'violated-ok' ? 2 : 0)

/** Key moments: at most two per phase by weight (6–8 in a full review); the rest are kept for «all observations». */
export function keyMoments(review: DoctrineReview): { key: number[]; rest: number[] } {
  const key: number[] = []
  for (const [phase] of PHASES) {
    const list = review.findings.map((f, i) => [f, i] as const).filter(([f]) => f.phase === phase).sort(([a], [b]) => findingWeight(b) - findingWeight(a) || a.seconds - b.seconds)
    key.push(...list.slice(0, 2).map(([, i]) => i))
  }
  key.sort((a, b) => review.findings[a].seconds - review.findings[b].seconds || a - b)
  return { key, rest: review.findings.map((_, i) => i).filter(i => !key.includes(i)) }
}

/** The 2–3 moments that decided the battle, for both sides, in time order. */
export function decisiveMoments(review: DoctrineReview): number[] {
  const ranked = review.findings.map((f, i) => [f, i] as const).filter(([f]) => f.mark !== 'violated-ok').sort(([a], [b]) => findingWeight(b) - findingWeight(a) || a.seconds - b.seconds)
  if (!ranked.length) return []
  const chosen = [ranked[0]]
  const otherSide = ranked.find(([f]) => f.side !== ranked[0][0].side)
  if (otherSide) chosen.push(otherSide)
  const third = ranked.find(x => !chosen.includes(x))
  if (third && findingWeight(third[0]) >= findingWeight(ranked[0][0]) * .6) chosen.push(third)
  return chosen.map(([, i]) => i).sort((a, b) => review.findings[a].seconds - review.findings[b].seconds)
}

/** Time spans of the four phases on the replay axis. */
export function phaseSpans(phases: BattlePhases | undefined, duration: number): { phase: DoctrinePhase; start: number; end: number }[] {
  if (!phases?.start) return []
  const end = Math.max(duration, phases.finale?.seconds ?? 0)
  const contact = Math.min(end, phases.start.seconds)
  const openingEnd = Math.min(end, Math.max(contact, phases.opening?.endSeconds ?? contact))
  const finale = Math.min(end, Math.max(openingEnd, phases.finale?.seconds ?? end))
  return ([['start', 0, contact], ['opening', contact, openingEnd], ['turning', openingEnd, finale], ['finale', finale, end]] as const)
    .filter(([, a, b]) => b - a > .5).map(([phase, start, stop]) => ({ phase, start, end: stop }))
}

/** One sentence of the phase narrative that says what happened in it. */
function phaseStory(phases: BattlePhases | undefined, phase: DoctrinePhase): string {
  const text = phases?.text
  if (!text) return ''
  if (phase === 'start') return text.start.at(-1) ?? ''
  if (phase === 'opening') return text.opening[0] ?? ''
  if (phase === 'turning') return text.turningPoints[0] ?? ''
  return text.finale.at(-1) ?? ''
}

export interface DoctrineRenderOptions {
  /** Colour of the report owner; the opponent has the other one. */
  side?: Side
  phases?: BattlePhases
  duration?: number
  /** Losses of [own, enemy] in a time window, when frames are available. */
  losses?: (t0: number, t1: number) => [number, number] | null
}

const who = (f: DoctrineFinding, own: Side) => {
  const side = findingSide(f, own)
  return `<span class="who side-${side}"><i aria-hidden="true"></i><b>${esc(DOCTRINE_VERDICT[f.side][f.mark])}</b></span><span class="who-side">${esc(SIDE_NAME[side])}</span>`
}
const line = (cls: string, label: string, value: DoctrineLine | undefined, part = '') => value ? `<p class="moment-line ${cls}" data-doctrine-line="${esc(JSON.stringify(value))}"${part ? ` data-doctrine-part="${part}"` : ''} hidden><span class="moment-label">${esc(label)}</span> <span class="moment-text"></span></p>` : ''
const SHOULD_LABEL: Record<DoctrineMark, string> = { complies: 'Почему сработало', 'deviation-worked': 'Почему сработало', 'violated-costly': 'Как надо было', 'violated-ok': 'Как надо было' }

/** One moment: time link · who · what happened · consequence · doctrine verdict · how it should be · history under a toggle. */
function momentCard(f: DoctrineFinding, index: number, options: DoctrineRenderOptions, compact = false): string {
  const own = options.side ?? 'blue'
  const [t0, t1] = f.window ?? [f.seconds, f.seconds + 30]
  const cost = compact ? null : options.losses?.(Math.max(0, t0), t1)
  const enemyMistake = f.side === 'enemy' && mistake(f.mark)
  return `<article class="moment mark-${f.mark} who-${f.side}${compact ? ' compact' : ''}" id="doctrine-point-${index}" data-doctrine-point="${index}">
    <button type="button" class="moment-time" data-doctrine-focus="${index}" aria-label="${esc(`Смотреть момент ${time(doctrineStart(f))}`)}">▶ ${time(doctrineStart(f))}</button>
    <div class="moment-body">
      <p class="moment-kicker">${who(f, own)}<span class="moment-mark">${esc(DOCTRINE_MARK_LABEL[f.mark])}</span></p>
      <h4 class="moment-title"><span data-doctrine-title="${esc(f.rule)}"></span> <small>${esc(DOCTRINE_PRINCIPLES[f.principle] ?? '')}</small></h4>
      <p class="moment-what">${esc(f.text)}</p>
      ${cost ? `<p class="moment-cost">${esc(`Потери за ${time(Math.max(0, t0))}–${time(t1)}: ваши — ${cost[0]}, противника — ${cost[1]}.`)}</p>` : ''}
      ${line('why', 'Почему', f.why, 'measured')}
      ${enemyMistake ? `<p class="moment-line counter"><span class="moment-label">Как использовать</span> <span class="moment-text" data-doctrine-counter="${esc(f.rule)}"></span></p>` : line('should', SHOULD_LABEL[f.mark], f.should)}
      ${compact ? '' : `<details class="moment-history" data-doctrine-ref="${esc(f.rule)}" data-doctrine-mark="${f.mark}" data-doctrine-index="${index}" hidden></details>`}
    </div>
  </article>`
}

/** «Бой решили:» — the decisive moments as chips linking to their cards. */
export function doctrineVerdictHtml(value: DoctrineReview | undefined, options: DoctrineRenderOptions = {}): string {
  const review = readableDoctrine(value)
  const list = review ? decisiveMoments(review) : []
  if (!review || !list.length) return ''
  const own = options.side ?? 'blue'
  return `<div class="hero-verdict"><p class="report-kicker">Бой решили</p><ul class="decisive">${list.map(i => {
    const f = review.findings[i], side = findingSide(f, own)
    return `<li><button type="button" class="decisive-chip side-${side} mark-${f.mark}" data-moment-link="${i}"><time>${time(doctrineStart(f))}</time><b><i aria-hidden="true"></i>${esc(DOCTRINE_VERDICT[f.side][f.mark].toLocaleLowerCase('ru'))}</b><span data-doctrine-title="${esc(f.rule)}">${esc(DOCTRINE_PRINCIPLES[f.principle] ?? f.rule)}</span></button></li>`
  }).join('')}</ul></div>`
}

/** Enemy design in one line. */
export function doctrineEnemyHtml(value: DoctrineReview | undefined): string {
  const review = readableDoctrine(value)
  return review?.enemy.doctrine ? `<p class="hero-enemy"><span class="report-kicker">Замысел противника</span> <span>${esc(review.enemy.text)}</span></p>` : ''
}

/** Key moments of the battle by phase (owner feedback of 17 December 2026):
 * at most two per phase, each a compact card; the remaining findings are folded
 * into «all observations» grouped by principle. An empty slot for the AI
 * lessons follows the moments. Library texts are filled in by hydrateDoctrineReview. */
export function doctrineReviewHtml(value: DoctrineReview | undefined, className = '', options: DoctrineRenderOptions = {}): string {
  const review = readableDoctrine(value)
  if (!review) return ''
  const { key, rest } = keyMoments(review)
  const spans = phaseSpans(options.phases, options.duration ?? 0)
  const phases = PHASES.map(([phase, title]) => {
    const list = key.filter(i => review.findings[i].phase === phase)
    const story = phaseStory(options.phases, phase)
    if (!list.length && !story) return ''
    const span = spans.find(s => s.phase === phase)
    return `<section class="moment-phase phase-${phase}"><header class="moment-phase-head"><h3>${esc(title)}</h3>${span ? `<span>${time(span.start)}–${time(span.end)}</span>` : ''}</header>
      ${story ? `<p class="phase-story">${esc(story)}</p>` : ''}${list.map(i => momentCard(review.findings[i], i, options)).join('')}</section>`
  }).join('')
  const groups = doctrineGroups(review).map(([id, list]) => [id, list.filter(i => rest.includes(i))] as const).filter(([, list]) => list.length)
  if (typeof window !== 'undefined') setTimeout(() => void hydrateDoctrineReview(document))
  return `<section data-i18n-system data-i18n-report class="doctrine-review key-moments${className ? ` ${className}` : ''}"><h2 class="report-heading">Ключевые моменты боя</h2>
    ${phases}</section>
    <div data-ai-lessons></div>
    ${rest.length ? `<details data-i18n-system data-i18n-report class="all-observations"><summary>${esc(`Все наблюдения по доктрине (${rest.length})`)}</summary>
      ${groups.map(([id, list]) => `<section class="observation-group"><h4>${esc(DOCTRINE_PRINCIPLES[id] ?? id)}</h4>${list.map(i => momentCard(review.findings[i], i, options, true)).join('')}</section>`).join('')}</details>` : ''}`
}

/** Main lesson (rule and its formulation) and the task for the next battle, compact. */
export function doctrineLessonHtml(value: DoctrineReview | undefined): string {
  const review = readableDoctrine(value)
  if (!review?.lesson || !DOCTRINE_RULES[review.lesson.rule]) return ''
  const index = review.findings.findIndex(f => f.rule === review.lesson!.rule && f.side === 'own')
  return `<section data-i18n-system data-i18n-report class="report-lesson doctrine-summary">
    <div class="doctrine-lesson"><p class="report-kicker">Главный урок</p><h3><span data-doctrine-title="${esc(review.lesson.rule)}">${esc(DOCTRINE_PRINCIPLES[review.lesson.principle] ?? '')}</span></h3><div data-doctrine-lesson="${esc(review.lesson.rule)}"></div>${index >= 0 ? `<button type="button" class="report-link" data-doctrine-focus="${index}">▶ Смотреть этот момент</button>` : ''}</div>
    ${review.task ? `<div class="doctrine-task"><p class="report-kicker">Задание на следующий бой</p><p data-doctrine-task="${esc(review.task.rule)}"></p></div>` : ''}</section>`
}

let pending: Promise<DoctrineLibrary> | null = null
let loaded: DoctrineLibrary | null = null
/** One request per session; the JSON is a separate asset outside the JS shell. */
export function loadDoctrineLibrary(): Promise<DoctrineLibrary> {
  return pending ??= fetch(new URL('../game/doctrine/library.json', import.meta.url).href).then(r => { if (!r.ok) throw new Error(`doctrine library ${r.status}`); return r.json() as Promise<DoctrineLibrary> })
    .then(library => (loaded = library))
    .catch(error => { pending = null; throw error })
}

const ERA_RANK: Record<string, number> = { modern: 0, postwar: 1, classic: 2 }
/** Example for a point: the most recent era available (owner feedback of 17 December 2026),
 * rotating among that era's examples by the point index so neighbouring points differ.
 * `avoid` holds examples already shown in this report: cards do not repeat one while the rule has others. */
export const exampleFor = (library: DoctrineLibrary, ids: string[], index: number, avoid?: ReadonlySet<string>): string | undefined => {
  const all = ids.filter(id => library.examples[id])
  const fresh = avoid ? all.filter(id => !avoid.has(id)) : all
  const known = fresh.length ? fresh : all
  const best = Math.min(...known.map(id => ERA_RANK[library.examples[id].era] ?? 3))
  const top = known.filter(id => (ERA_RANK[library.examples[id].era] ?? 3) === best)
  return top.length ? top[Math.abs(index) % top.length] : undefined
}
const paragraph = (cls: string, label: string, text: string) => `<p class="${cls}"><strong>${esc(label)}</strong> <span>${esc(text)}</span></p>`
/** Collapsed example: the summary shows «place, year» and the one-line link to the battle; the full text opens on demand.
 * Libraries without titles or links (before 17 December 2026) fall back to the plain paragraph. */
export const exampleHtml = (library: DoctrineLibrary, id: string, label: string, link?: string): string => {
  const example = library.examples[id]
  if (!example.title || !link) return paragraph('doctrine-history', label, example.text) + (link ? paragraph('doctrine-example-link', 'Связь с этим боем:', link) : '')
  return `<details class="doctrine-history doctrine-example" data-doctrine-example="${esc(id)}"><summary><strong>${esc(label)}</strong> <span>${esc(example.title)}</span> — <span>${esc(link)}</span></summary><p><span>${esc(example.text)}</span></p></details>`
}
/** A why/should line: the library template with the values measured in the battle. */
export const doctrineText = (library: DoctrineLibrary, [key, ...values]: DoctrineLine): string | null => {
  const template = library.explain?.[key]
  return template ? template.replace(/\{(\d+)\}/g, (_, n: string) => String(values[Number(n)] ?? '')) : null
}
/** Text in the interface language. Fragments of catalogued sentences (the
 * measured half of a why line, the place and date of an example) are cut from
 * the translated sentence and refreshed on a language change. */
const localized = (source: string) => translateGeneratedText(source, t, true)
/** The measured half of a why line («Измерено …»); the rule half repeats the rule title above. */
export function measuredPart(text: string): string {
  const at = text.search(/(?:^|\s)(?:Измерено|Виміряно|Measured)(?=[\s:])/u)
  return at > 0 ? text.slice(at).trim() : text
}
/** Title of an example: its own title, else the place and date before the first colon. */
export function exampleTitle(text: string): [string, string] {
  const at = text.indexOf(': ')
  return at > 0 && at < 90 ? [text.slice(0, at), text.slice(at + 2)] : ['', text]
}
const safeLink = (url: string | undefined) => url && /^https:\/\//u.test(url) ? url : ''

function historyHtml(library: DoctrineLibrary, id: string, relation: string): string {
  const example = library.examples[id]
  const own = example.title
  const [title, rest] = own ? [own, example.text] : exampleTitle(localized(example.text))
  const body = rest.charAt(0).toLocaleUpperCase() + rest.slice(1)
  const link = safeLink(example.link ?? example.sources?.[0])
  // A derived title is cut from the translated text, so it is not retranslated.
  const fragment = own ? '' : ' data-no-translate'
  return `<summary data-doctrine-example="${esc(id)}"><span class="history-head"><span class="history-label">Исторический пример:</span> <strong${fragment}>${esc(title || String(example.year))}</strong></span>
    <span class="history-relation"><span>Связь с этим боем:</span> <span>${esc(relation)}</span></span></summary>
    <div class="history-body"><p${fragment}>${esc(body)}</p>${link ? `<p><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Источник ↗</a></p>` : ''}</div>`
}

/** Fill the doctrine placeholders below `root` with library texts. Only
 * verified examples exist in the runtime library, so nothing unverified is shown. */
export function fillDoctrineReview(root: ParentNode, library: DoctrineLibrary): void {
  const rules = new Map(library.rules.map(r => [r.id, r]))
  const shown = new Set<string>()
  const each = (selector: string, fill: (el: HTMLElement) => void) => { for (const el of Array.from(root.querySelectorAll<HTMLElement>(selector))) fill(el) }
  each('[data-doctrine-line]', el => {
    let text: string | null = null
    try { text = doctrineText(library, JSON.parse(el.dataset.doctrineLine ?? '')) } catch { /* Malformed saved data: keep the line hidden. */ }
    const target = el.querySelector<HTMLElement>('.moment-text')
    if (!text || !target) return
    if (el.dataset.doctrinePart === 'measured') { target.setAttribute('data-no-translate', ''); target.textContent = measuredPart(localized(text)) }
    else target.textContent = text
    el.hidden = false
  })
  each('[data-doctrine-ref]', el => {
    const rule = rules.get(el.dataset.doctrineRef ?? '')
    if (!rule) return
    const mark = el.dataset.doctrineMark
    const deviation = mark === 'deviation-worked' && rule.deviation && library.examples[rule.deviation.example]
    const id = deviation ? rule.deviation!.example : exampleFor(library, rule.examples, Number(el.dataset.doctrineIndex) || 0, shown)
    if (!id || !library.examples[id]) return
    shown.add(id)
    // The relation is the library's own line for this example (links), else its sign of compliance or violation — never an invented comparison.
    el.innerHTML = historyHtml(library, id, deviation ? rule.deviation!.text : rule.links?.[id] ?? (mark === 'complies' ? rule.comply : rule.violate))
    el.hidden = false
  })
  each('[data-doctrine-title]', el => { const rule = rules.get(el.dataset.doctrineTitle ?? ''); if (rule) el.textContent = rule.title })
  each('[data-doctrine-counter]', el => { const rule = rules.get(el.dataset.doctrineCounter ?? ''); if (rule) el.textContent = rule.counter })
  each('[data-doctrine-task]', el => { const rule = rules.get(el.dataset.doctrineTask ?? ''); if (rule) el.textContent = rule.task })
  each('[data-doctrine-lesson]', el => {
    const rule = rules.get(el.dataset.doctrineLesson ?? '')
    if (!rule) return
    const source = library.sources[rule.source.key]
    el.innerHTML = `<p>${esc(rule.formulation)}</p>${source ? `<p class="doctrine-source"><span>Источник:</span> <cite data-no-translate>${esc(`${source.author}. ${source.title}, ${source.year < 0 ? '≈500 BC' : source.year}`)}</cite></p>` : ''}`
  })
}

let listening = false
/** Lazy-load the library and fill placeholders; a failed load leaves the deterministic points in place. */
export async function hydrateDoctrineReview(root: ParentNode = document): Promise<void> {
  if (!root.querySelector('[data-doctrine-ref],[data-doctrine-lesson],[data-doctrine-task],[data-doctrine-counter],[data-doctrine-title],[data-doctrine-line]')) return
  if (!listening && typeof window !== 'undefined') {
    listening = true
    // Cut fragments follow the interface language (also when the report pack arrives late).
    window.addEventListener(LOCALE_CHANGED, () => { if (loaded) fillDoctrineReview(document, loaded) })
  }
  try { fillDoctrineReview(root, await loadDoctrineLibrary()) } catch { /* Library unavailable offline: keep the review without historical notes. */ }
}
