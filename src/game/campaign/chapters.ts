/** Stable chapter IDs: future saves and entitlements must not depend on UI order. */
export const CAMPAIGN_CHAPTERS = [
  { id: 'kombat', title: 'КОМБАТ', access: 'free', status: 'available', scope: 'sector',
    description: 'Десять операций. Путь от капитана до полковника: три повышения и семь боевых наград.' },
  { id: 'company-memories', title: 'Путь ротного', access: 'test', status: 'available', scope: 'sector',
    description: 'Десять воспоминаний в одном районе: от скрытой разведки до командования ротой. Ударные группы, выход из сковывания и цена решения. Открыто для тестирования.' },
  { id: 'colonel-career', title: 'Карьера полковника', access: 'subscription', status: 'planned', scope: 'sector',
    description: 'Сложные бои за район обороны: удержание позиций, изматывающие операции и управление резервами.' },
  { id: 'generals-cross', title: 'Крест Генерала', access: 'subscription', status: 'planned', scope: 'front',
    description: 'Судьбоносный риск и тяжёлый выбор: принимать потери на одном участке, чтобы дать шанс другим.',
    futureMode: 'Генерал', futureScale: 'Один фронт · до 10 районов обороны' },
  { id: 'commander-policy', title: 'Политика Главкома', access: 'subscription', status: 'planned', scope: 'theater',
    description: 'Решения на всех картах одновременно. Распределение армий, времени и ответственности между фронтами.',
    futureMode: 'Главком', futureScale: 'Весь театр · до 10 фронтов' },
] as const
export type CampaignChapterId = typeof CAMPAIGN_CHAPTERS[number]['id']
export const PLANNED_CHAPTERS = CAMPAIGN_CHAPTERS.filter(chapter => chapter.status === 'planned')

/** Design limits only. These modes are not registered with the battle engine. */
export const FUTURE_COMMAND_SCOPES = {
  sector: { parent: 'front', unit: 'Район обороны', commander: 'Комбат' },
  front: { parent: 'theater', unit: 'Фронт', commander: 'Бригадный генерал', maxChildren: 10 },
  theater: { parent: null, unit: 'Театр', commander: 'Главком', maxChildren: 10 },
} as const
