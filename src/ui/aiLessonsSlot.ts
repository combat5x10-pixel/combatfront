import { updateLessonStrengths, worstMarks } from '../../shared/ai-lessons.mjs'
import { aiExceptionsForReport, aiFindings, aiLessonsForReport, fullDoctrineReview } from '../game/doctrine/lessons'
import { storedAiLessons } from '../game/enemy/lessonStore'
import { fillAiLessons } from './aiLessons'
import type { BattleRecord, ReplayRecording } from '../types'

/** Report screens: fill the `[data-ai-lessons]` slot of a battle report.
 * The stored lesson memory of this device answers first (it holds exactly what
 * was learned); otherwise a recording with the battle's lesson snapshot is
 * reviewed again. Battles without lessons leave the slot empty. */
export function fillReportAiLessons(root: ParentNode, record: Pick<BattleRecord, 'id'> & Partial<BattleRecord>, recording?: ReplayRecording | null): void {
  if (!root.querySelector('[data-ai-lessons]')) return
  // lessonRules:2 — lessons the AI side broke in an emergency (its recorded intent).
  const aiSide = recording?.aiLessons?.side
  const exceptions = aiExceptionsForReport(aiSide ? recording?.aiIntent?.[aiSide] : undefined, record.outcome === 'victory' ? true : record.outcome === 'defeat' ? false : undefined)
  const stored = storedAiLessons(record.id)
  if (stored) { fillAiLessons(root, stored.items, stored.before, stored.school, exceptions); return }
  const before = recording?.aiLessons?.before
  if (!recording || !before || !record.side) return
  const review = fullDoctrineReview(recording, record as BattleRecord)
  if (!review) return
  const after = updateLessonStrengths(before, worstMarks(aiFindings(review)))
  fillAiLessons(root, aiLessonsForReport(review, before, after), before, recording.aiLessons?.school, exceptions)
}
