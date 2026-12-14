import './battleObjective.css'
import { scenarioObjectiveLabel, type BattleScenario } from '../core/scenario'
import type { FieldRulesChoice } from '../core/types'
import { FIELD_RULES_DESCRIPTIONS, FIELD_RULES_LABELS } from './fieldRules'

/** A fresh briefing for every new battle, before a room or simulation starts. */
export function showBattleObjective(signal: AbortSignal, scenario?: BattleScenario, fieldRules?: FieldRulesChoice): Promise<boolean> {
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
  // The rule mode is shown before entering, including to the joining player.
  if (fieldRules && fieldRules !== 'classic') {
    const rules = document.createElement('p')
    rules.className = 'battle-objective-rules'
    rules.dataset.rules = fieldRules
    const caption = document.createElement('span'), name = document.createElement('strong'), detail = document.createElement('span')
    caption.textContent = 'Правила боя:'
    name.textContent = FIELD_RULES_LABELS[fieldRules]
    detail.textContent = FIELD_RULES_DESCRIPTIONS[fieldRules]
    rules.append(caption, ' ', name, document.createElement('br'), detail)
    dialog.querySelector('#battle-objective-detail')!.after(rules)
  }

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
