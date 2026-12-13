export type TrainingDifficulty = 'basic' | 'tactical' | 'adaptive' | 'exam'

export const TRAINING_LEVELS = [
  { id: 'basic', label: '1 · Лёгкая', shortLabel: 'ИИ 1/4', description: 'Простые планы, небольшой резерв и осторожная поддержка.', actionInterval: 2.5, strategyInterval: 2.5, commitment: 75, advance: 4, planning: 0 },
  { id: 'tactical', label: '2 · Средняя', shortLabel: 'ИИ 2/4', description: 'Использует укрытия, концентрирует силы и выбирает слабые участки.', actionInterval: 1.5, strategyInterval: 1.5, commitment: 75, advance: 4, planning: 1 },
  { id: 'adaptive', label: '3 · Высокая', shortLabel: 'ИИ 3/4', description: 'Оценивает маршруты, обходит сильные позиции, готовит удар резервом.', actionInterval: 1, strategyInterval: 1, commitment: 75, advance: 5, planning: 2 },
  { id: 'exam', label: '4 · Максимальная', shortLabel: 'ИИ 4/4', description: 'Устойчивый план операции, разведка боем, огневая подготовка и развитие прорыва. Решение каждые 0,7 с, раннее прикрытие флангов и тыла. Темп можно настроить.', actionInterval: .7, strategyInterval: .7, commitment: 75, advance: 6, planning: 3 },
] as const

export function getTrainingLevel(difficulty: unknown) {
  return TRAINING_LEVELS.find(level => level.id === difficulty) ?? TRAINING_LEVELS[0]
}
