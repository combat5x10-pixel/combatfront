import type { LessonMark, LessonRule, LessonSnapshot } from './ai-lessons.mjs'

export type SchoolSource = 'server' | 'client'
export type SchoolCandidateState = 'queued' | 'checking' | 'trial' | 'rejected'
export type SchoolDecision = 'adopted' | 'trial' | 'rejected'
export type SchoolMarks = Partial<Record<LessonRule, LessonMark>>
export interface SchoolCheckSummary { pairs: number; scoreOn: number; scoreOff: number; violationsOn: number; violationsOff: number; strength: number; at: number }
export interface SchoolEvidence { pressure: number; battles: number; costly: number; ok: number; complies: number; worked: number; server: number; client: number; commanders: string[]; lastAt: number }
export interface SchoolLesson { strength: number; adoptedAt: number; adoptedRevision: number; check?: SchoolCheckSummary; evidence?: SchoolEvidence }
export interface SchoolCandidate { state: SchoolCandidateState; since: number; attempts: number; decidedAt?: number; decidedPressure?: number; check?: SchoolCheckSummary }
export interface SchoolHistory { revision: number; at: number; rule: LessonRule; decision: 'nominated' | SchoolDecision; strength?: number; check?: SchoolCheckSummary }
export interface SchoolPersonal { strengths: LessonSnapshot; seq: number; updatedAt: number }
export interface AiSchool {
  revision: 1
  /** School revision: grows with every adopted lesson. */
  version: number
  updatedAt: number
  lessons: Partial<Record<LessonRule, SchoolLesson>>
  candidates: Partial<Record<LessonRule, SchoolCandidate>>
  evidence: Partial<Record<LessonRule, SchoolEvidence>>
  /** Personal lessons of Academy commanders (server-verified evidence). */
  personal: Record<string, SchoolPersonal>
  history: SchoolHistory[]
  surveys: { day: number; count: number }
  /** The running Academy check (src/game/academy/school-check.ts). */
  active?: unknown
}
export interface PublicSchool {
  revision: 1; version: number; updatedAt: number
  lessons: AiSchool['lessons']; candidates: AiSchool['candidates']
  evidence: Partial<Record<LessonRule, Pick<SchoolEvidence, 'pressure' | 'battles' | 'costly' | 'ok' | 'server' | 'client'>>>
  personal: Record<string, { strengths: LessonSnapshot; seq: number }>
  history: SchoolHistory[]
  active?: { rule: LessonRule; done: number; total: number }
}
export interface LessonOrigin {
  origin: 'school' | 'personal' | 'both' | 'none'
  adoptedAt?: number; schoolStrength?: number; check?: SchoolCheckSummary; battles?: number
  personalStrength?: number
  candidate?: SchoolCandidateState
}
export declare const AI_SCHOOL_REVISION: 1
export declare const AI_SCHOOL_MATCH_RULES: 'ai-school:1'
export declare const AI_SCHOOL_CONFIG: {
  readonly weight: Readonly<Record<SchoolSource, number>>
  readonly nominate: number; readonly minBattles: number; readonly clientDaily: number
  readonly pairs: number; readonly horizonSeconds: number; readonly scoreTolerance: number
  readonly retryPressure: number; readonly maxAttempts: number; readonly surveysPerDay: number
  readonly history: number; readonly commanders: number
}
export declare function isSchoolMark(v: unknown): v is LessonMark
export declare function normalizeSchoolMarks(v: unknown): SchoolMarks
export declare function validSchoolMarks(v: unknown): v is SchoolMarks
export declare function emptySchool(): AiSchool
export declare function normalizeSchool(v: unknown): AiSchool
export declare function schoolSnapshot(school: Pick<AiSchool, 'lessons'> | PublicSchool | null | undefined): LessonSnapshot
export declare function mergeLessonLayers(school: LessonSnapshot | undefined, personal: LessonSnapshot | undefined): LessonSnapshot
export declare function commanderLessons(school: AiSchool | PublicSchool | null | undefined, commander: string): LessonSnapshot
export declare function proposedStrength(pressure: number | undefined): number
export declare function recordSchoolEvidence(school: unknown, input: { commander: string; source: SchoolSource; at: number; marks: unknown }): { school: AiSchool; nominated: LessonRule[] }
export declare function learnPersonal(school: unknown, commander: string, marks: unknown, at: number): AiSchool
export declare function nextSchoolCandidate(school: AiSchool): LessonRule | undefined
export declare function decideSchoolCheck(summary: Omit<SchoolCheckSummary, 'at'> | null | undefined): SchoolDecision
export declare function applySchoolDecision(school: unknown, rule: LessonRule, summary: Omit<SchoolCheckSummary, 'at'>, at: number): { school: AiSchool; decision: SchoolDecision | null }
export declare function takeSurvey(school: unknown, at: number): { school: AiSchool; allowed: boolean }
export declare function publicSchool(school: unknown): PublicSchool
export declare function lessonOrigins(school: AiSchool | PublicSchool | null | undefined, personal: LessonSnapshot | undefined): Partial<Record<LessonRule, LessonOrigin>>
