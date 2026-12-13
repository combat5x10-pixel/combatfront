import {deterministicHash} from '../../core/deterministic'
import type {EnemyTuning} from '../../core/enemy-ai'
import type {TrainingDifficulty} from '../../core/training'
import {ACADEMY_RULES,tuningFingerprint,type CommanderId,type LessonKind} from './domain'

/** Alternative approaches to the same starting policy share one frozen corpus.
 * A retry or another report must not redraw an easier examination. */
export function verificationPlan(commander:CommanderId,difficulty:TrainingDifficulty,kind:LessonKind,base:EnemyTuning){
 const key=JSON.stringify([ACADEMY_RULES,commander,difficulty,kind,tuningFingerprint(base)])
 // Controller repairs must not redraw an easier corpus for a rejected trial.
 const {tacticalPlans:_plans,...corpusBaseline}=base
 const corpusKey=JSON.stringify(['rules:12:terrain:2:logistics:1:artillery:1:academy:10:policy:9',commander,difficulty,kind,tuningFingerprint(corpusBaseline)])
 return {key,seed:deterministicHash(0x51ac,corpusKey)}
}
