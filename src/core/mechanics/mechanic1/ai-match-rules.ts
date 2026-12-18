/** Controller markers of battles with AI commanders under the school rules
 * (`ai-school:1`, owner decision of 18 December 2026: lessons work in all
 * battles). One place decides which markers a new match records: since 18
 * December 2026 new matches record `lessonRules:2` (lessons are hard
 * constraints on every order, see lesson-rules.ts) with its threshold `lessonHard`. Matches created before this version keep the controllers in
 * their checkpoints and re-simulate exactly as before. */
import {AI_SCHOOL_MATCH_RULES} from '../../../../shared/ai-school.mjs'
import {normalizeLessonSnapshot,type LessonSnapshot} from '../../../../shared/ai-lessons.mjs'
import {TEMPO_RULES} from './tempo'
import {FINALE_RULES} from './finale'
import {DOCTRINES,DOCTRINE_RULES,type DoctrineId} from './doctrine'
import {LESSON_RULES} from './lessons'
import {LESSON_HARD_THRESHOLD} from './doctrine'
import type {BotCtx} from './bot'

export {AI_SCHOOL_MATCH_RULES}
export type AiMatchKind='training'|'championship'|'tournament'|'academy-lesson'|'school-check'
export interface AiControllerRules {tempoRules:typeof TEMPO_RULES;finaleRules:typeof FINALE_RULES;doctrineRules:typeof DOCTRINE_RULES;endgameRules:1;lessonRules:typeof LESSON_RULES}

/** Markers of a new AI controller of the given battle kind. Training keeps
 * its creation in createDefenseBotCtx (same markers). */
export function aiControllerRulesForMatch(_kind:AiMatchKind):AiControllerRules {
  return {tempoRules:TEMPO_RULES,finaleRules:FINALE_RULES,doctrineRules:DOCTRINE_RULES,endgameRules:1,lessonRules:LESSON_RULES}
}

/** Doctrine style of an Academy commander: fixed per officer, so the 18
 * commanders stay diverse (defense in depth, active defense, offensive,
 * deceptive) whatever lessons they share. Friendly and enemy officers of the
 * same index have different styles. */
export function commanderDoctrine(id:string):DoctrineId|undefined {
  const m=/^(friendly|enemy):([0-8])$/.exec(id)
  if(!m)return undefined
  return DOCTRINES[(Number(m[2])+(m[1]==='enemy'?2:0))%DOCTRINES.length]
}

/** Restored-controller seed for createBotCtx: the markers plus the doctrine style. */
export function aiControllerSeed(kind:AiMatchKind,defenseRules:0|1|2,doctrineId?:DoctrineId):Record<string,unknown> {
  const r=aiControllerRulesForMatch(kind)
  return {...(defenseRules?{defenseRules}:{}),finaleRules:r.finaleRules,tempoRules:r.tempoRules,doctrineRules:r.doctrineRules,endgameRules:r.endgameRules,...(doctrineId?{doctrineId}:{})}
}

/** Give a new controller its lesson snapshot under the match's marker. The
 * snapshot is copied; a controller without the doctrine layer is unchanged. */
export function applyMatchLessons(bot:BotCtx,lessons:LessonSnapshot|undefined,kind:AiMatchKind):BotCtx {
  if(bot.doctrineRules!==DOCTRINE_RULES)return bot
  bot.lessonRules=aiControllerRulesForMatch(kind).lessonRules
  bot.lessonHard=LESSON_HARD_THRESHOLD
  bot.lessons=normalizeLessonSnapshot(lessons)
  return bot
}
