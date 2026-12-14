import { FIELD_RULES_MODES, type FieldRulesChoice } from '@core/types'

/** Pre-battle rule mode labels (ТЗ 14.12.2026, раздел 1). Shown in the lobby,
 * the room list, the pre-battle dialog and battle history — never on the field. */
export const FIELD_RULES_LABELS: Record<FieldRulesChoice, string> = {
  classic: 'Классика',
  entrench: 'Окопы',
  'entrench-links': 'Окопы, связь, РЭБ',
}
export const FIELD_RULES_DESCRIPTIONS: Record<FieldRulesChoice, string> = {
  classic: 'Нынешние правила без изменений.',
  entrench: 'Посты окапываются: укреплённая клетка снижает урон от огня и скрывает пост.',
  'entrench-links': 'Окопы и связь: донесения постов без связи устаревают, приказы им идут с задержкой; глубокие окопы глушат связь противника.',
}

const STORAGE_KEY = 'kombat.fieldRules'
export function readStoredFieldRules(): FieldRulesChoice {
  try {
    const value = globalThis.localStorage?.getItem(STORAGE_KEY)
    return FIELD_RULES_MODES.includes(value as FieldRulesChoice) ? value as FieldRulesChoice : 'classic'
  } catch { return 'classic' }
}
export function storeFieldRules(choice: FieldRulesChoice): void {
  try { globalThis.localStorage?.setItem(STORAGE_KEY, choice) } catch { /* private mode: keep the in-memory choice */ }
}
export function nextFieldRules(current: FieldRulesChoice, offset: number): FieldRulesChoice {
  const index = FIELD_RULES_MODES.indexOf(current)
  return FIELD_RULES_MODES[(index + offset + FIELD_RULES_MODES.length) % FIELD_RULES_MODES.length]
}
