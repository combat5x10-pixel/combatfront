import { escapeHtml as esc } from './commandUi'
import { AI_LESSON_TEXT } from '../game/doctrine/lessons'
import type { LessonRule } from '../../shared/ai-lessons.mjs'
import type { PublicSchool, SchoolCandidateState } from '../../shared/ai-school.mjs'

/** Academy screen: the school of AI commander lessons (ai-school:1). Adopted
 * lessons with their date and check, rules under check, and how many
 * commanders keep personal lessons on top of the school. */
const pct = (s: number) => `${Math.round(s * 100)}%`
const day = (at: number) => { const d = new Date(at); return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}` }
const name = (rule: string) => AI_LESSON_TEXT[rule as LessonRule]?.short ?? rule
const STATE: Record<SchoolCandidateState, string> = {
  queued: 'в очереди на проверку',
  checking: 'идёт проверка',
  trial: 'пробный: нарушения не снизились',
  rejected: 'отклонён: результат хуже',
}

export function aiSchoolMarkup(school: PublicSchool | null | undefined): string {
  if (!school) return ''
  const adopted = Object.entries(school.lessons ?? {}).sort((a, b) => (b[1]!.adoptedAt - a[1]!.adoptedAt))
  const candidates = Object.entries(school.candidates ?? {})
  const personal = Object.values(school.personal ?? {}).filter(p => Object.keys(p.strengths ?? {}).length).length
  const lesson = ([rule, l]: [string, NonNullable<PublicSchool['lessons'][LessonRule]>]) => `<li data-ai-school-lesson="${esc(rule)}"><strong>${esc(name(rule))}</strong> · принят ${day(l.adoptedAt)} · сила ${pct(l.strength)}${l.check ? ` · пар боёв ${l.check.pairs}, нарушения ${pct(l.check.violationsOn)} с уроком против ${pct(l.check.violationsOff)} без него, счёт ${pct(l.check.scoreOn)} против ${pct(l.check.scoreOff)}` : ''}${l.evidence ? ` · боёв с доказательствами: ${l.evidence.battles}` : ''}</li>`
  const candidate = ([rule, c]: [string, NonNullable<PublicSchool['candidates'][LessonRule]>]) => {
    const progress = c.state === 'checking' && school.active?.rule === rule ? ` (${school.active.done} из ${school.active.total} боёв)` : ''
    return `<li data-ai-school-candidate="${esc(rule)}"><strong>${esc(name(rule))}</strong> · ${esc(STATE[c.state])}${progress}${school.evidence?.[rule as LessonRule] ? ` · боёв с доказательствами: ${school.evidence[rule as LessonRule]!.battles}` : ''}</li>`
  }
  return `<section class="ai-school" aria-label="Школа ИИ-комбатов"><h2>Школа ИИ-комбатов</h2>
<p class="ac-caption">Урок, выученный одним ИИ-комбатом, Академия проверяет парными боями с уроком и без него. Принятый урок получают все ИИ-комбаты: в бою действует наибольшая сила из школьной и личной. Стиль доктрины у каждого комбата свой.</p>
<p>Редакция школы: <strong>${school.version}</strong> · ИИ-комбатов с личными уроками: <strong>${personal}</strong></p>
${adopted.length ? `<h3>Уроки школы</h3><ul>${adopted.map(lesson as never).join('')}</ul>` : '<p>Принятых уроков школы пока нет.</p>'}
${candidates.length ? `<h3>На проверке Академии</h3><ul>${candidates.map(candidate as never).join('')}</ul>` : ''}</section>`
}
