import type { DoctrineFinding, DoctrineMark, DoctrineReview } from '../game/doctrine/detectors'
import { DOCTRINE_PRINCIPLES, DOCTRINE_RULES, type DoctrinePhase } from '../game/doctrine/catalog'
import { escapeHtml as esc, formatDuration as time } from './commandUi'

/** Runtime doctrine library (src/game/doctrine/library.json, generated). It
 * holds verified examples only and is fetched lazily by report screens. */
export interface DoctrineLibrary {
  revision: number
  sources: Record<string, { title: string; author: string; year: number; url: string }>
  principles: { id: string; name: string; formulation: string; source: string; examples: string[] }[]
  rules: { id: string; principle: string; title: string; formulation: string; counter: string; task: string; source: { key: string; note?: string }; examples: string[]; deviation: { example: string; text: string } | null }[]
  examples: Record<string, { era: 'classic' | 'modern'; year: number; text: string; sources: string[] }>
}

export const DOCTRINE_MARK_LABEL: Record<DoctrineMark, string> = {
  complies: 'Соблюдено',
  'violated-costly': 'Нарушено, и это стоило дорого',
  'violated-ok': 'Нарушено без последствий',
  'deviation-worked': 'Отступление оправдалось',
}

const point = (f: DoctrineFinding, index: number) => `<li class="doctrine-point doctrine-${f.mark} doctrine-${f.side}" data-doctrine-rule="${esc(f.rule)}">
  <p class="doctrine-point-head"><strong class="doctrine-mark">${esc(DOCTRINE_MARK_LABEL[f.mark])}</strong> <span class="doctrine-time">${time(f.seconds)}</span> <span class="doctrine-principle">${esc(DOCTRINE_PRINCIPLES[f.principle] ?? '')}</span> <span class="doctrine-rule" data-doctrine-title="${esc(f.rule)}"></span></p>
  <p class="doctrine-evidence">${esc(f.text)}</p>
  <p class="doctrine-ref" data-doctrine-ref="${esc(f.rule)}" data-doctrine-mark="${f.mark}" data-doctrine-index="${index}" hidden></p>
</li>`

/** Doctrinal points of one phase (owner spec of 14 December 2026, section 9). */
export function doctrinePhasePoints(review: DoctrineReview | undefined, phase: DoctrinePhase): string {
  if (review?.revision !== 1) return ''
  const items = review.findings.map((f, i) => [f, i] as const).filter(([f]) => f.phase === phase)
  return items.length ? `<div class="doctrine-points"><p class="doctrine-label">По доктрине</p><ul>${items.map(([f, i]) => point(f, i)).join('')}</ul></div>` : ''
}

/** Enemy design, main lesson and task for the next battle. Library texts are filled in by hydrateDoctrineReview. */
export function doctrineSummaryHtml(review: DoctrineReview | undefined, heading: string): string {
  if (review?.revision !== 1) return ''
  const rule = (id: string) => DOCTRINE_RULES[id]
  const mistakes = review.enemy.mistakes.filter(id => rule(id))
  const enemy = `<section class="doctrine-enemy"><${heading}>Замысел противника</${heading}><p>${esc(review.enemy.text)}</p>${mistakes.length ? `<p class="doctrine-label">Ошибки противника и как их использовать</p><ul>${mistakes.map(id => `<li><strong data-doctrine-title="${esc(id)}"></strong> <span data-doctrine-counter="${esc(id)}"></span></li>`).join('')}</ul>` : ''}</section>`
  const lesson = review.lesson && rule(review.lesson.rule) ? `<section class="doctrine-lesson"><${heading}>Главный урок</${heading}><p><strong>${esc(DOCTRINE_PRINCIPLES[review.lesson.principle] ?? '')}</strong> <span data-doctrine-title="${esc(review.lesson.rule)}"></span></p><div data-doctrine-lesson="${esc(review.lesson.rule)}"></div></section>` : ''
  const task = review.task && rule(review.task.rule) ? `<section class="doctrine-task"><${heading}>Задание на следующий бой</${heading}><p data-doctrine-task="${esc(review.task.rule)}"></p></section>` : ''
  return `<div class="doctrine-summary">${enemy}${lesson}${task}</div>`
}

let pending: Promise<DoctrineLibrary> | null = null
/** One request per session; the JSON is a separate asset outside the JS shell. */
export function loadDoctrineLibrary(): Promise<DoctrineLibrary> {
  return pending ??= fetch(new URL('../game/doctrine/library.json', import.meta.url).href).then(r => { if (!r.ok) throw new Error(`doctrine library ${r.status}`); return r.json() as Promise<DoctrineLibrary> })
    .catch(error => { pending = null; throw error })
}

const exampleFor = (library: DoctrineLibrary, ids: string[], index: number) => {
  const known = ids.filter(id => library.examples[id])
  const era = index % 2 ? 'modern' : 'classic'
  return known.find(id => library.examples[id].era === era) ?? known[0]
}
const paragraph = (cls: string, label: string, text: string) => `<p class="${cls}"><strong>${esc(label)}</strong> <span>${esc(text)}</span></p>`

/** Fill the doctrine placeholders below `root` with library texts. Only
 * verified examples exist in the runtime library, so nothing unverified is shown. */
export function fillDoctrineReview(root: ParentNode, library: DoctrineLibrary): void {
  const rules = new Map(library.rules.map(r => [r.id, r]))
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-doctrine-ref]'))) {
    const rule = rules.get(el.dataset.doctrineRef ?? '')
    if (!rule) continue
    const deviation = el.dataset.doctrineMark === 'deviation-worked' && rule.deviation && library.examples[rule.deviation.example]
    const id = deviation ? rule.deviation!.example : exampleFor(library, rule.examples, Number(el.dataset.doctrineIndex) || 0)
    if (!id) continue
    el.innerHTML = paragraph('doctrine-history', deviation ? 'Похожее отступление в истории:' : 'Исторический пример:', deviation ? rule.deviation!.text : library.examples[id].text)
    el.hidden = false
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-doctrine-title]'))) {
    const rule = rules.get(el.dataset.doctrineTitle ?? '')
    if (rule) el.textContent = rule.title
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-doctrine-counter]'))) {
    const rule = rules.get(el.dataset.doctrineCounter ?? '')
    if (rule) el.textContent = rule.counter
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-doctrine-task]'))) {
    const rule = rules.get(el.dataset.doctrineTask ?? '')
    if (rule) el.textContent = rule.task
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-doctrine-lesson]'))) {
    const rule = rules.get(el.dataset.doctrineLesson ?? '')
    const principle = library.principles.find(p => p.id === rule?.principle)
    if (!rule || !principle) continue
    const ids = [...new Set([...rule.examples, ...principle.examples])].filter(id => library.examples[id])
    const classic = ids.find(id => library.examples[id].era === 'classic'), modern = ids.find(id => library.examples[id].era === 'modern')
    const source = library.sources[rule.source.key]
    el.innerHTML = [`<p>${esc(principle.formulation)}</p>`, `<p>${esc(rule.formulation)}</p>`,
      ...[classic, modern].filter((id): id is string => !!id).map(id => paragraph('doctrine-history', 'Исторический пример:', library.examples[id].text)),
      ...(rule.deviation && library.examples[rule.deviation.example] ? [paragraph('doctrine-history', 'Когда отступление оправдано:', rule.deviation.text)] : []),
      ...(source ? [`<p class="doctrine-source"><span>Источник:</span> <cite data-no-translate>${esc(`${source.author}. ${source.title}, ${source.year < 0 ? '≈500 BC' : source.year}`)}</cite></p>`] : [])].join('')
  }
}

/** Lazy-load the library and fill placeholders; a failed load leaves the deterministic points in place. */
export async function hydrateDoctrineReview(root: ParentNode = document): Promise<void> {
  if (!root.querySelector('[data-doctrine-ref],[data-doctrine-lesson],[data-doctrine-task],[data-doctrine-counter],[data-doctrine-title]')) return
  try { fillDoctrineReview(root, await loadDoctrineLibrary()) } catch { /* Library unavailable offline: keep the review without historical notes. */ }
}
