import { localeTag } from '../i18n'
import type { ArtilleryBattleMetrics } from '../core/artilleryMetrics'

const number = (value: number): string => Math.max(0, Number.isFinite(value) ? value : 0).toLocaleString(localeTag(), { maximumFractionDigits: 1 })

/** The battle result already states the objective. Report the gun's useful work,
 * not a second score for the single gun that ended the battle. */
export function artillerySummaryHtml(metric: ArtilleryBattleMetrics | undefined): string {
  if (!metric) return ''
  const damage = metric.troopCasualties > 0
    ? `<strong>${number(metric.troopCasualties)} бойцов противника поражено</strong>`
    : metric.gunDamage > 0 ? 'Огонь нанёс урон артиллерии противника.'
      : metric.shotsFired > 0 ? 'Выстрелы не нанесли подтверждённого урона.' : 'Артиллерия не стреляла.'
  return `<section class="artillery-summary"><h3>Огневая поддержка</h3><p>${damage}</p>${metric.shotsFired > 0 ? `<p>Выстрелов: ${number(metric.shotsFired)} · с попаданием: ${number(metric.effectiveShots)}.</p>` : ''}${metric.complete ? '' : '<p class="result-note">Статистика сохранилась только за часть боя.</p>'}</section>`
}
