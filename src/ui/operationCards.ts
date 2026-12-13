import type { Side } from '../core/types'
import type { OperationAnalysis } from '../game/operationAnalysis'
import { escapeHtml as esc, formatDuration } from './commandUi'
import type { TerrainFact } from '../game/terrainEvidence'

export function terrainEvidenceCards(facts: TerrainFact[] | undefined, side: Side, sectorLabel?: (sector: number) => string): string {
  const own = (facts ?? []).filter(f => f.side === side)
  if (!own.length) return ''
  return `<details class="tactical-details"><summary>Факторы местности · ${own.length} эпизодов в подборке</summary><p>Первые ${Math.min(20, own.length)} примеров из подборки разных пар и факторов; полный журнал хранится в записи боя. Множители относятся к указанному событию, а не к общей причине исхода.</p>${own.slice(0, 20).map(f => `<article><p>${esc(f.description)}</p><button type="button" class="replay-insight-jump br-review-textbutton" data-operation-id="terrain-${esc(f.id)}" data-operation-sector="${f.sector}" data-insight-seconds="${f.seconds}" data-insight-col="${f.cell.col}" data-insight-row="${f.cell.row}" data-insight-id="terrain-${esc(f.id)}">${formatDuration(f.seconds)}${sectorLabel ? ` · ${esc(sectorLabel(f.sector))}` : ''} · событие ${esc(f.id)} · проверить в повторе</button></article>`).join('')}</details>`
}

/** Both report surfaces use the same recorded operation IDs and replay anchors. */
export function operationCards(analysis: OperationAnalysis | undefined, side: Side, sectorLabel?: (sector: number) => string): string {
  if (!analysis) return ''
  const operations = analysis.operations.filter(operation => operation.side === side)
  const labels = { reached: 'Клетка достигнута', stopped: 'Попытка не завершена', lost: 'Группа потеряна', merged: 'Объединение', unknown: 'Итог не установлен' }
  return `<section class="tactical-details br-review-operations"><h2>Отдельные группы и попытки · ${operations.length}</h2>
    <p>Группы выделены по записанным идентификаторам и движениям. Цель перемещения и результат показаны отдельно от предположений о замысле.</p>
    ${operations.map((operation, index) => `<details class="tactical-details"><summary>${index + 1}. ${esc(labels[operation.outcome])} · ${formatDuration(operation.startSeconds)}${sectorLabel ? ` · ${esc(sectorLabel(operation.sector))}` : ''}${operation.partialEffects.length ? ' · есть частичный эффект' : ''}</summary>
      <p>${esc(operation.observation)}</p><p>${esc(operation.consequence)}</p>
      ${operation.partialEffects.map(effect => `<p><strong>Пополнение.</strong> ${esc(effect.description)} Наблюдаемый интервал: ${effect.durationSeconds} с.</p>`).join('')}
      ${operation.lineage.length ? `<p><strong>Состав.</strong> ${operation.lineage.map(link => esc(`${formatDuration(link.seconds)}: ${link.sourceId} ${link.kind === 'split' ? 'выделил' : 'объединился с'} ${link.targetId}`)).join('; ')}.</p>` : ''}
      ${operation.concurrentOperationIds.length ? `<p>Одновременные отдельные действия: ${operation.concurrentOperationIds.map(id => esc(analysis.operations.find(p => p.id === id)?.unitIds.join(', ') ?? id)).join('; ')}. Совпадение по времени не доказывает согласованный замысел.</p>` : ''}
      <button type="button" class="replay-insight-jump br-review-textbutton" data-operation-id="${esc(operation.id)}" data-operation-sector="${operation.sector}" data-insight-seconds="${operation.replay.seconds}" data-insight-col="${operation.replay.cell.col}" data-insight-row="${operation.replay.cell.row}" data-insight-id="${esc(operation.id)}">Проверить в повторе · ${formatDuration(operation.startSeconds)}–${formatDuration(operation.endSeconds)}</button>
      <details><summary>Доказательства и границы вывода</summary><p>Подразделения: ${operation.unitIds.map(esc).join(', ')}. События: ${operation.evidenceEventIds.map(esc).join(', ') || 'сопоставление кадров'}.</p><ul>${operation.limitations.map(text => `<li>${esc(text)}</li>`).join('')}</ul></details>
    </details>`).join('') || '<p>Запись не содержит достаточно данных для выделения отдельных манёвров.</p>'}
    ${analysis.limitations.map(text => `<p class="result-note">${esc(text)}</p>`).join('')}
  </section>`
}
