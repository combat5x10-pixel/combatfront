export type LessonRule = 'P2.1'|'P3.1'|'P3.2'|'P4.1'|'P4.2'|'P5.1'|'P5.3'|'P6.1'|'P6.2'|'P7.1'|'P7.2'|'P8.1'|'P8.2'|'P9.1'|'P9.2'|'P10.1'|'P10.2'|'P11.1'|'P11.2'|'P12.1'|'P13.1'|'P13.2'|'P14.1'|'P14.2'
export type LessonMark = 'complies'|'violated-costly'|'violated-ok'|'deviation-worked'
/** Strength 0..1 per rule; absent = no lesson. */
export type LessonSnapshot = Partial<Record<LessonRule, number>>
export interface LessonEvent {
  battle: string; at: number; rule: LessonRule; mark: LessonMark; seconds: number
  /** Russian evidence of the finding («Что было»), from the player's report perspective. */
  text: string
  why?: [string, ...Array<string|number>]
  cells?: string[]
  before: number; after: number
}
export interface LessonMemory {
  revision: 1
  commander: string
  /** Increases with every learned battle; the larger copy wins between devices. */
  seq: number
  updatedAt: number
  strengths: LessonSnapshot
  history: LessonEvent[]
  battles: Array<{ id: string; at: number; before: LessonSnapshot; after: LessonSnapshot }>
}
export declare const LESSON_RULE_IDS: readonly LessonRule[]
export declare const LESSON_CONFIG: {
  readonly revision: 1
  readonly gain: Readonly<Record<'violated-costly'|'violated-ok', number>>
  readonly decay: Readonly<Record<'complies'|'deviation-worked', number>>
  readonly cap: number; readonly floor: number; readonly history: number; readonly battles: number
}
export declare function isLessonRule(v: unknown): v is LessonRule
export declare function normalizeLessonSnapshot(v: unknown): LessonSnapshot
export declare function worstMarks(findings: ReadonlyArray<{ rule: string; mark: string }>): Partial<Record<LessonRule, LessonMark>>
export declare function updateLessonStrengths(before: LessonSnapshot | undefined, marks: Partial<Record<LessonRule, LessonMark>>): LessonSnapshot
export declare function normalizeLessonMemory(v: unknown, commander?: string): LessonMemory
export declare function validLessonMemory(v: unknown): v is LessonMemory
