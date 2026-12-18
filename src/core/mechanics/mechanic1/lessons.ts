/** AI commander lessons in the controller config. A controller with a lesson
 * marker carries the snapshot of its commander's lesson strengths taken at
 * battle start; the behaviours live in the doctrine layer (doctrine.ts:
 * lessonOrders, lessonOrderFactor, lessonActive) and, from lessonRules:2, in the
 * order gate (lesson-rules.ts). They act only through ordinary orders.
 *
 * - lessonRules:1 (17 December 2026): a lesson of strength s acts in a battle
 *   with probability s and scales order values. Saved battles and checkpoints
 *   with this marker keep exactly these decisions.
 * - lessonRules:2 (18 December 2026, new controllers): every lesson acts; a
 *   lesson of strength ≥ `lessonHard` (0.5, recorded in the controller) is a
 *   hard constraint on every order of every branch, weaker ones are soft value
 *   factors. Only an emergency at the own gun may break a hard lesson, and that
 *   is recorded in the intent (`aiIntent.exceptions`).
 *
 * Controllers without a marker — saved battles, Academy proofs, tournament
 * ladders, championship and brigade — keep their decisions exactly. The config
 * interface stays `lessons: {rule: strength}`. */
import {LESSON_RULE_IDS,normalizeLessonSnapshot,type LessonRule,type LessonSnapshot} from '../../../../shared/ai-lessons.mjs'
import {LESSON_HARD_THRESHOLD} from './doctrine'
import type {BotCtx} from './bot'

/** Lesson rules of new controllers. */
export const LESSON_RULES=2 as const
export const LESSON_RULES_V1=1 as const
export type LessonRulesRevision=1|2
export {LESSON_RULE_IDS,LESSON_HARD_THRESHOLD}
export type {LessonRule,LessonSnapshot}

/** Snapshot read from a saved controller: known rules, strengths 0.02..1 at 0.01 steps. */
export function restoreLessons(value:unknown):LessonSnapshot { return normalizeLessonSnapshot(value) }
/** Hard-lesson threshold read from a saved lessonRules:2 controller. */
export function restoreLessonHard(value:unknown):number {
  return typeof value==='number'&&Number.isFinite(value)&&value>=.05&&value<=1?Math.round(value*100)/100:LESSON_HARD_THRESHOLD
}

/** Give a new controller its commander's lessons. Lessons need the doctrine
 * layer: a controller without doctrineRules is returned unchanged. The
 * snapshot is copied, so later learning never alters a running battle.
 * `options.rules: 1` builds the 17 December controller (tests, re-simulation). */
export function applyLessons(bot:BotCtx,lessons:unknown,options:{rules?:LessonRulesRevision;hard?:number}={}):BotCtx {
  if(bot.doctrineRules!==1)return bot
  const rules=options.rules??LESSON_RULES
  bot.lessonRules=rules
  bot.lessons=restoreLessons(lessons)
  if(rules===2)bot.lessonHard=restoreLessonHard(options.hard)
  else delete bot.lessonHard
  return bot
}
