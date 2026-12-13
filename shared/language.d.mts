export type GameLocale = 'ru' | 'uk' | 'en'
export const GAME_LOCALES: readonly GameLocale[]
export function normalizeGameLocale(value: unknown, fallback?: GameLocale): GameLocale
export function gameLocale(env: unknown): GameLocale
export function hasGameLocale(env: unknown): boolean
export function withGameLocale<Env extends object>(env: Env, locale: unknown): Env
export function withRequestGameLocale<Env extends object>(env: Env, request: Request | undefined | null): Env
export function gameLocalizedText(env: unknown, ru: string, uk: string, en: string): string
export function gameLanguageInstructions(env: unknown): string
