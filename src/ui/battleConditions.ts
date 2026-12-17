import './battleConditions.css'
import {
  BASE_TROOP_CHOICES,
  DEFAULT_BASE_TROOPS,
  DEFAULT_RESERVE,
  FIELD_RULES_MODES,
  RESERVE_CHOICES,
  type FieldRulesChoice,
} from '../core/types'
import type { BattleScenario } from '../core/scenario'
import { getTrainingLevel, type TrainingDifficulty } from '../core/training'
import { TEMPO_LIMITS } from '../core/mechanics/mechanic1/tempo'
import { FIELD_RULES_DESCRIPTIONS, FIELD_RULES_LABELS, readStoredFieldRules, storeFieldRules } from './fieldRules'

/** «Условия боя» (17.12.2026): the pre-battle setup screen of a Комбат battle.
 * Only settings the engine records in MatchConfig are offered: the rule mode
 * (`fieldRules`) and the starting forces (`forces`). Battalion battles have no
 * game-speed rule; the AI order tempo follows the difficulty level. */
export interface BattleConditions {
  fieldRules: FieldRulesChoice
  /** Troops on each of the four bases at the start. */
  baseTroops: number
  /** Replacements per side for the whole battle. */
  reserve: number
}

export const DEFAULT_CONDITIONS: Readonly<BattleConditions> = { fieldRules: 'classic', baseTroops: DEFAULT_BASE_TROOPS, reserve: DEFAULT_RESERVE }

const FORCES_KEY = 'kombat.forces'
export function readStoredConditions(): BattleConditions {
  let baseTroops = DEFAULT_BASE_TROOPS, reserve = DEFAULT_RESERVE
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(FORCES_KEY) ?? 'null') as { baseTroops?: unknown; reserve?: unknown } | null
    if ((BASE_TROOP_CHOICES as readonly unknown[]).includes(raw?.baseTroops)) baseTroops = raw!.baseTroops as number
    if ((RESERVE_CHOICES as readonly unknown[]).includes(raw?.reserve)) reserve = raw!.reserve as number
  } catch { /* unreadable preference: defaults */ }
  return { fieldRules: readStoredFieldRules(), baseTroops, reserve }
}
export function storeConditions(conditions: BattleConditions): void {
  storeFieldRules(conditions.fieldRules)
  try { globalThis.localStorage?.setItem(FORCES_KEY, JSON.stringify({ baseTroops: conditions.baseTroops, reserve: conditions.reserve })) } catch { /* private mode */ }
}

export interface ConditionsContext {
  /** Online room: only the rule mode can be chosen (the deployed room schema has no `forces`). */
  online: boolean
  scenario?: BattleScenario
  difficulty: TrainingDifficulty
}

/** Compact summary rows for the pre-battle dialog. */
export interface ConditionsSummary {
  fieldRules: FieldRulesChoice
  /** Omitted when a scenario sets the forces. */
  forces?: { baseTroops: number; reserve: number }
  difficulty?: TrainingDifficulty
}

export function conditionsSummaryMarkup(summary: ConditionsSummary): HTMLElement {
  const list = document.createElement('dl')
  list.className = 'battle-conditions-summary'
  const row = (term: string, value: string, data?: string) => {
    const wrap = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd')
    dt.textContent = term
    dd.textContent = value
    if (data) dd.dataset.value = data
    wrap.append(dt, dd)
    list.append(wrap)
  }
  row('Правила', FIELD_RULES_LABELS[summary.fieldRules], summary.fieldRules)
  if (summary.forces) {
    row('На базах', `${summary.forces.baseTroops * 4} (4 × ${summary.forces.baseTroops})`)
    row('Резерв', String(summary.forces.reserve))
  }
  if (summary.difficulty) row('Противник', getTrainingLevel(summary.difficulty).label)
  return list
}

const option = (group: string, value: string | number, label: string, checked: boolean, disabled: boolean) =>
  `<label class="bc-option"><input type="radio" name="${group}" value="${value}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${label}</span></label>`

/** Opens the setup screen; resolves with the chosen conditions or null (back). */
export function chooseBattleConditions(signal: AbortSignal, context: ConditionsContext): Promise<BattleConditions | null> {
  if (signal.aborted) return Promise.resolve(null)
  const stored = readStoredConditions()
  // Online and scenario battles keep the standard or scenario forces.
  const forcesLocked = context.online || !!context.scenario
  let current: BattleConditions = forcesLocked ? { ...stored, baseTroops: DEFAULT_BASE_TROOPS, reserve: DEFAULT_RESERVE } : stored
  const level = getTrainingLevel(context.difficulty)

  const dialog = document.createElement('dialog')
  dialog.className = 'battle-objective battle-conditions'
  dialog.setAttribute('aria-labelledby', 'battle-conditions-title')
  dialog.innerHTML = `
    <form class="battle-conditions-content" method="dialog">
      <p class="battle-objective-label">ПЕРЕД БОЕМ</p>
      <h1 id="battle-conditions-title">Условия боя</h1>
      <fieldset class="bc-group">
        <legend>Правила боя</legend>
        <div class="bc-options bc-rules">${FIELD_RULES_MODES.map(mode => option('bc-rules', mode, FIELD_RULES_LABELS[mode], current.fieldRules === mode, false)).join('')}</div>
        <p class="bc-hint" id="bc-rules-hint"></p>
      </fieldset>
      <fieldset class="bc-group" ${forcesLocked ? 'disabled' : ''}>
        <legend>Войска на базах</legend>
        <div class="bc-options">${BASE_TROOP_CHOICES.map(n => option('bc-base', n, String(n * 4), current.baseTroops === n, forcesLocked)).join('')}</div>
        <p class="bc-hint" id="bc-base-hint"></p>
      </fieldset>
      <fieldset class="bc-group" ${forcesLocked ? 'disabled' : ''}>
        <legend>Резерв пополнений</legend>
        <div class="bc-options">${RESERVE_CHOICES.map(n => option('bc-reserve', n, String(n), current.reserve === n, forcesLocked)).join('')}</div>
        <p class="bc-hint" id="bc-reserve-hint"></p>
      </fieldset>
      <section class="bc-group bc-tempo" aria-labelledby="bc-tempo-title">
        <h2 id="bc-tempo-title">Скорость и темп</h2>
        <p class="bc-hint">Скорость боя обычная: в Комбате она не меняется.${context.online ? '' : ' <span id="bc-tempo-ai"></span>'}</p>
      </section>
      <div class="bc-actions">
        <button type="button" data-back>Назад</button>
        <button type="button" data-defaults>По умолчанию</button>
        <button type="submit" class="primary" data-next autofocus>Далее</button>
      </div>
    </form>
  `

  const text = (selector: string, value: string) => { const node = dialog.querySelector(selector); if (node) node.textContent = value }
  const render = () => {
    text('#bc-rules-hint', FIELD_RULES_DESCRIPTIONS[current.fieldRules])
    if (context.scenario) {
      text('#bc-base-hint', 'Расстановку войск задаёт сценарий.')
      text('#bc-reserve-hint', `Резервы задаёт сценарий · синие: ${context.scenario.reserves.blue}, красные: ${context.scenario.reserves.red}.`)
    } else if (context.online) {
      text('#bc-base-hint', 'В сетевом бою — стандартные силы.')
      text('#bc-reserve-hint', 'Пополнений на каждую сторону за весь бой.')
    } else {
      text('#bc-base-hint', `По ${current.baseTroops} бойцов на каждой из четырёх баз; у противника столько же.`)
      text('#bc-reserve-hint', 'Пополнений на каждую сторону за весь бой.')
    }
    text('#bc-tempo-ai', `Темп ИИ задаёт сложность «${level.label}»: не больше ${TEMPO_LIMITS[level.id]} приказов за 10 с.`)
    const defaults = dialog.querySelector<HTMLButtonElement>('[data-defaults]')!
    defaults.disabled = current.fieldRules === DEFAULT_CONDITIONS.fieldRules && current.baseTroops === DEFAULT_CONDITIONS.baseTroops && current.reserve === DEFAULT_CONDITIONS.reserve
  }
  const sync = () => {
    for (const input of Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type=radio]'))) {
      input.checked = input.name === 'bc-rules' ? input.value === current.fieldRules
        : input.name === 'bc-base' ? Number(input.value) === current.baseTroops
          : Number(input.value) === current.reserve
    }
    render()
  }
  dialog.addEventListener('change', event => {
    const input = event.target as HTMLInputElement
    if (input.name === 'bc-rules' && (FIELD_RULES_MODES as readonly string[]).includes(input.value)) current = { ...current, fieldRules: input.value as FieldRulesChoice }
    else if (input.name === 'bc-base' && !forcesLocked) current = { ...current, baseTroops: Number(input.value) }
    else if (input.name === 'bc-reserve' && !forcesLocked) current = { ...current, reserve: Number(input.value) }
    render()
  })
  dialog.querySelector('[data-defaults]')!.addEventListener('click', () => { current = { ...DEFAULT_CONDITIONS }; sync() })
  render()

  return new Promise(resolve => {
    let settled = false
    const finish = (value: BattleConditions | null) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      if (dialog.open) dialog.close()
      dialog.remove()
      resolve(value)
    }
    const onAbort = () => finish(null)
    signal.addEventListener('abort', onAbort, { once: true })
    dialog.addEventListener('cancel', event => { event.preventDefault(); finish(null) })
    dialog.querySelector('[data-back]')!.addEventListener('click', () => finish(null))
    dialog.querySelector('form')!.addEventListener('submit', event => {
      event.preventDefault()
      // Online/scenario forces are never stored over the player's training choice.
      storeConditions(forcesLocked ? { ...stored, fieldRules: current.fieldRules } : current)
      finish({ ...current })
    })
    document.body.appendChild(dialog)
    dialog.showModal()
  })
}
