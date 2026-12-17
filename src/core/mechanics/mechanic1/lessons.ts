/** AI commander lessons in the controller config (lessonRules:1, owner feedback
 * of 17 December 2026). A controller with this marker carries the snapshot of
 * its commander's lesson strengths taken at battle start; the corrective
 * behaviours live in the doctrine layer (doctrine.ts: lessonOrders,
 * lessonOrderFactor, lessonActive) and act only through ordinary orders.
 * Controllers without the marker — saved battles, Academy proofs, tournament
 * ladders, championship and brigade — keep their decisions exactly. */
import {LESSON_RULE_IDS,normalizeLessonSnapshot,type LessonRule,type LessonSnapshot} from '../../../../shared/ai-lessons.mjs'
import type {BotCtx} from './bot'

export const LESSON_RULES=1 as const
export {LESSON_RULE_IDS}
export type {LessonRule,LessonSnapshot}

/** Snapshot read from a saved controller: known rules, strengths 0.02..1 at 0.01 steps. */
export function restoreLessons(value:unknown):LessonSnapshot { return normalizeLessonSnapshot(value) }

/** Give a new controller its commander's lessons. Lessons need the doctrine
 * layer: a controller without doctrineRules is returned unchanged. The
 * snapshot is copied, so later learning never alters a running battle. */
export function applyLessons(bot:BotCtx,lessons:unknown):BotCtx {
  if(bot.doctrineRules!==1)return bot
  bot.lessonRules=LESSON_RULES
  bot.lessons=restoreLessons(lessons)
  return bot
}
