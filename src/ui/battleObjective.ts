import './battleObjective.css'
import { scenarioObjectiveLabel, type BattleScenario } from '../core/scenario'
import { conditionsSummaryMarkup, type ConditionsSummary } from './battleConditions'

/** A fresh briefing for every new battle, before a room or simulation starts.
 * `conditions` adds the compact «Условия боя» summary (rule mode, forces, opponent). */
export function showBattleObjective(signal: AbortSignal, scenario?: BattleScenario, conditions?: ConditionsSummary): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)

  const dialog = document.createElement('dialog')
  dialog.className = 'battle-objective'
  dialog.setAttribute('aria-labelledby', 'battle-objective-title')
  dialog.setAttribute('aria-describedby', 'battle-objective-detail')
  dialog.innerHTML = `
    <div class="battle-objective-content">
      <p class="battle-objective-label">ЦЕЛЬ БОЯ</p>
      <h1 id="battle-objective-title">Захватите артиллерию противника</h1>
      <p class="battle-objective-order">Прорвитесь к орудию врага.<br>Защитите своё.</p>
      <p id="battle-objective-detail">Захват или уничтожение вражеской артиллерии приносит победу.</p>
      <button type="button" autofocus>К бою</button>
    </div>
  `

  if (scenario) {
    dialog.querySelector('h1')!.textContent = scenarioObjectiveLabel(scenario)
    dialog.querySelector('.battle-objective-order')!.textContent = scenario.objective==='capture'
      ? 'Займите квадрат вражеской артиллерии.'
      : scenario.objective==='eliminate'
        ? 'У противника должны закончиться и наземные силы, и резервы.'
        : 'К концу времени победит сторона с большей численностью наземных войск на поле. При равенстве — ничья.'
    dialog.querySelector('#battle-objective-detail')!.textContent =
      `Стартовые резервы · синие: ${scenario.reserves.blue}, красные: ${scenario.reserves.red}.`
  }
  // The conditions are shown before entering, including to the joining player.
  if (conditions) dialog.querySelector('#battle-objective-detail')!.after(conditionsSummaryMarkup(conditions))

  return new Promise(resolve => {
    const finish = (confirmed: boolean) => {
      signal.removeEventListener('abort', onAbort)
      dialog.close()
      dialog.remove()
      resolve(confirmed)
    }
    const onAbort = () => finish(false)
    signal.addEventListener('abort', onAbort, { once: true })
    dialog.addEventListener('cancel', event => {
      event.preventDefault()
      finish(false)
    }, { once: true })
    dialog.querySelector('button')!.addEventListener('click', () => finish(true), { once: true })
    document.body.appendChild(dialog)
    dialog.showModal()
  })
}
