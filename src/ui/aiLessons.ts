import { escapeHtml as esc, formatDuration as time } from './commandUi'
import { hydrateDoctrineReview } from './doctrineReview'
import { DOCTRINE_PRINCIPLES } from '../game/doctrine/catalog'
import { AI_EXCEPTION_TEXT, AI_LESSON_TEXT, aiExceptionsForReport, aiLessonsForReport, type AiExceptionItem, type AiLessonItem } from '../game/doctrine/lessons'
import type { LessonRule, LessonSnapshot } from '../../shared/ai-lessons.mjs'
import type { AiLessonsSchool } from '../types'

/** «Выводы ИИ-комбата» (lessonRules:1). The report screens place
 * `<div data-ai-lessons>`; `fillAiLessons` writes this section into it. */
export { aiLessonsForReport, aiExceptionsForReport, type AiLessonItem, type AiExceptionItem }

const KIND_LABEL: Record<AiLessonItem['kind'], string> = {
  repeated: 'Повторная ошибка — урок усилен',
  learned: 'Новый урок',
  kept: 'Урок усвоен: правило соблюдено',
}
const pct = (s: number) => `${Math.round(s * 100)}%`
const day = (at: number) => { const d = new Date(at); return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}` }

/** ai-school:1 — where a lesson comes from: the Academy's school (adopted on a
 * date after a paired check), the commander's own memory, or a rule the
 * Academy is checking now. */
export function aiLessonOriginHtml(rule: LessonRule, school: AiLessonsSchool | undefined, personal: boolean): string {
  const adopted = school?.lessons[rule]
  if (adopted) {
    const check = adopted.pairs ? ` Проверка: пар боёв ${adopted.pairs}, нарушения ${pct(adopted.violationsOn ?? 0)} с уроком против ${pct(adopted.violationsOff ?? 0)} без него.` : ''
    return `<p class="ai-lesson-origin ai-lesson-origin-school"><strong>Урок школы Академии</strong> · принят ${day(adopted.adoptedAt)}.${check}</p>`
  }
  if (school?.checking?.includes(rule)) return '<p class="ai-lesson-origin ai-lesson-origin-check"><strong>На проверке Академии</strong> · урок может войти в школу для всех ИИ-комбатов.</p>'
  return personal ? '<p class="ai-lesson-origin"><strong>Личный урок комбата</strong></p>' : ''
}

export function aiLessonsHtml(items: readonly AiLessonItem[], school?: AiLessonsSchool): string {
  if (!items.length) return ''
  const item = (x: AiLessonItem) => `<article class="ai-lesson ai-lesson-${x.kind}" data-ai-lesson="${esc(x.rule)}">
  <p class="ai-lesson-head"><strong>${esc(KIND_LABEL[x.kind])}</strong> · <span>${esc(DOCTRINE_PRINCIPLES[x.principle] ?? x.principle)}</span> · <span data-doctrine-title="${esc(x.rule)}"></span> · <span class="ai-lesson-time">${time(x.seconds)}</span>${(x.cells ?? []).map(c => ` <span class="ai-lesson-cell">${esc(c)}</span>`).join('')}</p>
  <p class="ai-lesson-fact"><strong>${x.kind === 'kept' ? 'Что было:' : 'Ошибка:'}</strong> <span>${esc(x.fact)}</span></p>
  ${x.why ? `<p class="doctrine-why" data-doctrine-line="${esc(JSON.stringify(x.why))}" hidden><strong>Почему такой вывод:</strong> <span></span></p>` : ''}
  ${x.kind === 'kept' ? '' : `<p class="ai-lesson-next"><strong>Что изменится:</strong> <span>${esc(x.next)}</span></p>`}
  <p class="ai-lesson-strength">Сила урока: ${pct(x.before)} → ${pct(x.after)}.</p>
  ${aiLessonOriginHtml(x.rule, school, true)}
</article>`
  return `<section class="ai-lessons" data-i18n-system data-i18n-report><h2 class="report-heading">Выводы ИИ-комбата</h2>${items.map(item).join('')}</section>`
}

/** lessonRules:2 — lessons broken in an emergency, candidates for a new doctrinal principle. */
export function aiExceptionsHtml(items: readonly AiExceptionItem[]): string {
  if (!items.length) return ''
  const T = AI_EXCEPTION_TEXT
  const item = (x: AiExceptionItem) => `<article class="ai-lesson ai-lesson-exception" data-ai-exception="${esc(x.rule)}">
  <p class="ai-lesson-head"><strong>${esc(T.broken)}</strong> <span>${esc(AI_LESSON_TEXT[x.rule].short)}</span> · <span data-doctrine-title="${esc(x.rule)}"></span> · <span class="ai-lesson-time">${time(x.seconds)}</span>${x.cells.map(c => ` <span class="ai-lesson-cell">${esc(c)}</span>`).join('')}</p>
  <p class="ai-lesson-fact"><span>${esc(T.situation[x.situation])}</span></p>
  <p class="ai-lesson-next"><span>${esc(T.outcome[x.outcome])}</span></p>
</article>`
  return `<section class="ai-lessons ai-exceptions" data-i18n-system data-i18n-report><h3 class="report-heading">${esc(T.heading)}</h3>${items.map(item).join('')}<p class="ai-lessons-applied">${esc(T.candidate)}</p></section>`
}

/** Lessons the AI applied at the start of this battle (for the same report). */
export function aiLessonsAppliedHtml(before: LessonSnapshot | undefined, school?: AiLessonsSchool): string {
  const list = Object.entries(before ?? {}).filter(([rule, s]) => (s ?? 0) >= .3 && rule in AI_LESSON_TEXT).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).slice(0, 4)
  if (!list.length) return ''
  return `<p class="ai-lessons-applied" data-i18n-system data-i18n-report><strong>Учебный комбат учёл уроки:</strong> ${list.map(([rule]) => `<span>${esc(AI_LESSON_TEXT[rule as keyof typeof AI_LESSON_TEXT].short)}</span>${school?.lessons[rule as LessonRule] ? ' <span class="ai-lesson-badge">школа Академии</span>' : ''}`).join(', ')}</p>`
}

/** Fill every `[data-ai-lessons]` slot below `root`; an empty result leaves the slot empty. */
export function fillAiLessons(root: ParentNode, items: readonly AiLessonItem[], before?: LessonSnapshot, school?: AiLessonsSchool, exceptions: readonly AiExceptionItem[] = []): void {
  const html = aiLessonsAppliedHtml(before, school) + aiLessonsHtml(items, school) + aiExceptionsHtml(exceptions)
  const slots = Array.from(root.querySelectorAll<HTMLElement>('[data-ai-lessons]'))
  for (const slot of slots) { slot.innerHTML = html; slot.hidden = !html }
  if (html && slots.length) void hydrateDoctrineReview(root)
}
