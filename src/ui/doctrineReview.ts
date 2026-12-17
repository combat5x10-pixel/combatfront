import type { DoctrineFinding, DoctrineLine, DoctrineMark, DoctrineReview } from '../game/doctrine/detectors'
import { DOCTRINE_PRINCIPLES, DOCTRINE_RULES } from '../game/doctrine/catalog'
import { escapeHtml as esc, formatDuration as time } from './commandUi'

/** Runtime doctrine library (src/game/doctrine/library.json, generated). It
 * holds verified examples only and is fetched lazily by report screens. */
export interface DoctrineLibrary {
  revision: number
  sources: Record<string, { title: string; author: string; year: number; url: string }>
  principles: { id: string; name: string; formulation: string; source: string; examples: string[] }[]
  rules: { id: string; principle: string; title: string; formulation: string; comply: string; violate: string; counter: string; task: string; source: { key: string; note?: string }; examples: string[]
    /** One line per example: how it relates to a battle moment (library of 17 December 2026). */
    links?: Record<string, string>
    deviation: { example: string; text: string } | null }[]
  /** era: modern 2014–2026, postwar 1945–2013, classic before 1945; title: «place, year» for the collapsed toggle. */
  examples: Record<string, { era: 'classic' | 'postwar' | 'modern'; year: number; title?: string; text: string; sources: string[] }>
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
/** Replay time of a finding: the start of its window (revision 2) or its moment. */
/** The replay opens at the moment the decision was measured; the window only bounds the highlighted layer. */
export const doctrineStart = (f: DoctrineFinding) => f.seconds
const SHOULD_LABEL: Record<DoctrineMark, string> = { complies: 'Почему это сработало:', 'deviation-worked': 'Почему отступление оправдалось:', 'violated-costly': 'Как надо было:', 'violated-ok': 'Как надо было:' }
const line = (kind: 'why' | 'should', label: string, value: DoctrineLine | undefined) => value ? `<p class="doctrine-${kind}" data-doctrine-line="${esc(JSON.stringify(value))}" hidden><strong>${esc(label)}</strong> <span></span></p>` : ''

const point = (f: DoctrineFinding, index: number) => `<article class="doctrine-point doctrine-${f.mark} doctrine-${f.side}" id="doctrine-point-${index}" data-doctrine-point="${index}">
  <p class="doctrine-point-head"><strong class="doctrine-mark">${esc(DOCTRINE_MARK_LABEL[f.mark])}</strong> <span class="doctrine-side">${f.side === 'own' ? 'Вы' : 'Противник'}</span> <span class="doctrine-rule" data-doctrine-title="${esc(f.rule)}"></span></p>
  <p class="doctrine-links"><button type="button" class="doctrine-time" data-doctrine-focus="${index}">▶ ${time(doctrineStart(f))}</button>${(f.cells ?? []).map(c => `<button type="button" data-doctrine-focus="${index}" data-doctrine-cell="${esc(c)}">${esc(c)}</button>`).join('')}</p>
  <p class="doctrine-evidence"><strong>Что было:</strong> <span>${esc(f.text)}</span></p>
  ${line('why', 'Почему такой вывод:', f.why)}${line('should', SHOULD_LABEL[f.mark], f.should)}
  <div class="doctrine-ref" data-doctrine-ref="${esc(f.rule)}" data-doctrine-mark="${f.mark}" data-doctrine-index="${index}" hidden></div>
</article>`

/** Principles present in the review, in library order, with their findings' indices. */
export function doctrineGroups(review: DoctrineReview): [string, number[]][] {
  const groups = new Map<string, number[]>()
  review.findings.forEach((f, i) => groups.set(f.principle, [...groups.get(f.principle) ?? [], i]))
  return [...groups].sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)))
}

/** Detailed review grouped by principle (owner feedback of 14 December 2026):
 * each point says what happened, why the conclusion was made, what should
 * have been done and the historical parallel; times and cells are links to the
 * replay. Library texts are filled in by hydrateDoctrineReview. */
export function doctrineReviewHtml(value: DoctrineReview | undefined, className = ''): string {
  const review = readableDoctrine(value)
  if (!review) return ''
  const mistakes = review.enemy.mistakes.filter(id => DOCTRINE_RULES[id])
  const groups = doctrineGroups(review).map(([id, list]) => {
    const kept = list.filter(i => review.findings[i].mark === 'complies').length
    return `<section class="doctrine-group" data-doctrine-group="${esc(id)}"><h3>${esc(DOCTRINE_PRINCIPLES[id] ?? id)} <small>соблюдено: ${kept} · нарушено: ${list.length - kept}</small></h3>${list.map(i => point(review.findings[i], i)).join('')}</section>`
  }).join('')
  if (typeof window !== 'undefined') setTimeout(() => void hydrateDoctrineReview(document))
  return `<section data-i18n-system data-i18n-report class="doctrine-review${className ? ` ${className}` : ''}"><h2>Разбор по принципам доктрины</h2>
    <section class="doctrine-enemy"><h3>Замысел противника</h3><p>${esc(review.enemy.text)}</p>${mistakes.length ? `<p class="doctrine-label">Ошибки противника и как их использовать</p><ul>${mistakes.map(id => `<li><strong data-doctrine-title="${esc(id)}"></strong> <span data-doctrine-counter="${esc(id)}"></span></li>`).join('')}</ul>` : ''}</section>
    ${groups}</section>`
}

/** Main lesson (principle, rule, one historical example) and the task for the next battle, for the top of the report. */
export function doctrineLessonHtml(value: DoctrineReview | undefined): string {
  const review = readableDoctrine(value)
  if (!review?.lesson || !DOCTRINE_RULES[review.lesson.rule]) return ''
  const index = review.findings.findIndex(f => f.rule === review.lesson!.rule && f.side === 'own')
  return `<div class="doctrine-summary"><section class="doctrine-lesson"><h3>Главный урок</h3><p><strong>${esc(DOCTRINE_PRINCIPLES[review.lesson.principle] ?? '')}</strong> · <span data-doctrine-title="${esc(review.lesson.rule)}"></span></p><div data-doctrine-lesson="${esc(review.lesson.rule)}"></div>${index >= 0 ? `<button type="button" class="replay-insight-jump" data-doctrine-focus="${index}">Смотреть этот момент ↗</button>` : ''}</section>
    ${review.task ? `<section class="doctrine-task"><h3>Задание на следующий бой</h3><p data-doctrine-task="${esc(review.task.rule)}"></p></section>` : ''}</div>`
}

let pending: Promise<DoctrineLibrary> | null = null
/** One request per session; the JSON is a separate asset outside the JS shell. */
export function loadDoctrineLibrary(): Promise<DoctrineLibrary> {
  return pending ??= fetch(new URL('../game/doctrine/library.json', import.meta.url).href).then(r => { if (!r.ok) throw new Error(`doctrine library ${r.status}`); return r.json() as Promise<DoctrineLibrary> })
    .catch(error => { pending = null; throw error })
}

const ERA_RANK: Record<string, number> = { modern: 0, postwar: 1, classic: 2 }
/** Example for a point: the most recent era available (owner feedback of 17 December 2026),
 * rotating among that era's examples by the point index so neighbouring points differ. */
export const exampleFor = (library: DoctrineLibrary, ids: string[], index: number): string | undefined => {
  const known = ids.filter(id => library.examples[id])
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

/** Fill the doctrine placeholders below `root` with library texts. Only
 * verified examples exist in the runtime library, so nothing unverified is shown. */
export function fillDoctrineReview(root: ParentNode, library: DoctrineLibrary): void {
  const rules = new Map(library.rules.map(r => [r.id, r]))
  const each = (selector: string, fill: (el: HTMLElement) => void) => { for (const el of Array.from(root.querySelectorAll<HTMLElement>(selector))) fill(el) }
  each('[data-doctrine-line]', el => {
    let text: string | null = null
    try { text = doctrineText(library, JSON.parse(el.dataset.doctrineLine ?? '')) } catch { /* Malformed saved data: keep the line hidden. */ }
    if (!text) return
    el.querySelector('span')!.textContent = text
    el.hidden = false
  })
  each('[data-doctrine-ref]', el => {
    const rule = rules.get(el.dataset.doctrineRef ?? '')
    if (!rule) return
    const mark = el.dataset.doctrineMark
    const deviation = mark === 'deviation-worked' && rule.deviation && library.examples[rule.deviation.example]
    const id = deviation ? rule.deviation!.example : exampleFor(library, rule.examples, Number(el.dataset.doctrineIndex) || 0)
    if (!id) return
    // The parallel is the library's own sign of compliance or violation, never an invented comparison.
    el.innerHTML = deviation ? (library.examples[id].title ? exampleHtml(library, id, 'Похожее отступление в истории:', rule.deviation!.text) : paragraph('doctrine-history', 'Похожее отступление в истории:', rule.deviation!.text))
      : exampleHtml(library, id, 'Исторический пример:', rule.links?.[id]) + paragraph('doctrine-parallel', 'Связь с этим боем:', mark === 'complies' ? rule.comply : rule.violate)
    el.hidden = false
  })
  each('[data-doctrine-title]', el => { const rule = rules.get(el.dataset.doctrineTitle ?? ''); if (rule) el.textContent = rule.title })
  each('[data-doctrine-counter]', el => { const rule = rules.get(el.dataset.doctrineCounter ?? ''); if (rule) el.textContent = rule.counter })
  each('[data-doctrine-task]', el => { const rule = rules.get(el.dataset.doctrineTask ?? ''); if (rule) el.textContent = rule.task })
  each('[data-doctrine-lesson]', el => {
    const rule = rules.get(el.dataset.doctrineLesson ?? '')
    const principle = library.principles.find(p => p.id === rule?.principle)
    if (!rule || !principle) return
    // The rule's own examples come first: they carry the link to the battle.
    const example = exampleFor(library, rule.examples, 0) ?? exampleFor(library, principle.examples, 0)
    const source = library.sources[rule.source.key]
    el.innerHTML = [`<p>${esc(rule.formulation)}</p>`, ...(example ? [exampleHtml(library, example, 'Исторический пример:', rule.links?.[example])] : []),
      ...(source ? [`<p class="doctrine-source"><span>Источник:</span> <cite data-no-translate>${esc(`${source.author}. ${source.title}, ${source.year < 0 ? '≈500 BC' : source.year}`)}</cite></p>`] : [])].join('')
  })
}

/** Lazy-load the library and fill placeholders; a failed load leaves the deterministic points in place. */
export async function hydrateDoctrineReview(root: ParentNode = document): Promise<void> {
  if (!root.querySelector('[data-doctrine-ref],[data-doctrine-lesson],[data-doctrine-task],[data-doctrine-counter],[data-doctrine-title],[data-doctrine-line]')) return
  try { fillDoctrineReview(root, await loadDoctrineLibrary()) } catch { /* Library unavailable offline: keep the review without historical notes. */ }
}
