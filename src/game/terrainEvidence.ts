import type { GridCell, Side } from '../core/types'
import type { TerrainCombatEvidence } from '../core/mechanics/mechanic1/terrain-events'

export interface TerrainFact { id: string; seconds: number; endSeconds: number; sector: number; side?: Side; cell: GridCell; sourceId?: string; targetId?: string; description: string }
/** Describe actual engine factors. A formula result is not a measured casualty. */
export function terrainFacts(events: Array<{ id: string | number; seconds: number; endSeconds?: number; sector?: number; side?: Side; entityId?: string; targetId?: string; to?: GridCell; terrain?: TerrainCombatEvidence }>): TerrainFact[] {
  const seen = new Set<string>(), selected = { blue: 0, red: 0, unknown: 0 }
  return events.flatMap(e => {
    const t = e.terrain
    if (!t || !e.to) return []
    // Reports are a bounded set of examples; the archive retains every raw
    // event. Repeated seconds of one firing pair must not swamp all other facts.
    const key = JSON.stringify([e.sector, e.side, e.entityId, e.targetId, e.to, t.kind, t.cover, t.height, t.exposure, t.blocker, t.actualDamage !== undefined])
    const side = e.side ?? 'unknown'
    if (seen.has(key) || selected[side] >= 60) return []
    seen.add(key); selected[side]++
    const number = (n: number) => Math.round(n * 100) / 100
    const at = (p: GridCell) => `${String.fromCharCode(65 + p.col)}${p.row + 1}`
    const description = t.kind === 'blocked'
      ? `Прямой огонь ${e.entityId ?? ''} по ${e.targetId ?? ''} закрыт${t.blocker ? ` промежуточной клеткой ${at(t.blocker)}` : ''}. Это преграда линии огня, а не уменьшение урона укрытием цели.`
      : `${t.kind === 'artillery' ? 'Артиллерийский' : 'Прямой'} огонь ${e.entityId ?? ''} по ${e.targetId ?? ''}, ${at(e.to)}: укрытие ×${number(t.cover)}, высота ×${number(t.height)}, уязвимость на переходе ×${number(t.exposure)}. Исходный урон ${number(t.rawDamage)}, после множителей ${number(t.adjustedDamage)}.${t.actualDamage === undefined ? ' Фактически списанные потери этим событием не измерены.' : ` Фактически списано ${number(t.actualDamage)}.`}`
    return [{ id: String(e.id), seconds: e.seconds, endSeconds: e.endSeconds ?? e.seconds, sector: e.sector ?? 0, side: e.side, cell: e.to, sourceId: e.entityId, targetId: e.targetId, description }]
  })
}
