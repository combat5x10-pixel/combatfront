export interface CommandRank {
  title: string
  minVictories: number
}

export const COMMAND_RANKS: readonly CommandRank[] = [
  { title: 'Комбат', minVictories: 0 },
  { title: 'Комбриг', minVictories: 10 },
  { title: 'Комполка', minVictories: 20 },
  { title: 'Комдив', minVictories: 30 },
  { title: 'Комкор', minVictories: 40 },
  { title: 'Командующий сектором', minVictories: 50 },
  { title: 'Командующий армией', minVictories: 70 },
  { title: 'Главком', minVictories: 100 },
]

export interface RankProgress {
  current: CommandRank
  next: CommandRank | null
  victories: number
  remaining: number
  progress: number
}

export function getRankProgress(victories: number): RankProgress {
  const safeVictories = Math.max(0, Math.floor(victories || 0))
  let current = COMMAND_RANKS[0]
  let next: CommandRank | null = null

  for (let index = 0; index < COMMAND_RANKS.length; index++) {
    const rank = COMMAND_RANKS[index]
    if (safeVictories >= rank.minVictories) current = rank
    else {
      next = rank
      break
    }
  }

  if (!next) {
    return { current, next: null, victories: safeVictories, remaining: 0, progress: 1 }
  }

  const span = next.minVictories - current.minVictories
  const earned = safeVictories - current.minVictories
  return {
    current,
    next,
    victories: safeVictories,
    remaining: Math.max(0, next.minVictories - safeVictories),
    progress: span > 0 ? Math.max(0, Math.min(1, earned / span)) : 1,
  }
}

const RANK_GENITIVE: Readonly<Record<string, string>> = {
  Комбат: 'комбата',
  Комбриг: 'комбрига',
  Комполка: 'комполка',
  Комдив: 'комдива',
  Комкор: 'комкора',
  'Командующий сектором': 'командующего сектором',
  'Командующий армией': 'командующего армией',
  Главком: 'главкома',
}

export function rankTargetLabel(rank: CommandRank): string {
  return RANK_GENITIVE[rank.title] ?? rank.title.toLowerCase()
}
