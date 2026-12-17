import {reinforcementRemaining,trainingReserve} from './battle-limits'
import { clearArtilleryHud, updateArtilleryHud } from '../../../ui/artilleryHud'
import type { Side } from '../../types'
import type { GameState } from './game-types'
import { armyStrength } from './army-strength'

function updateLabel(id: string, text: string, className?: string): void {
  const element = document.getElementById(id)!
  // HUD polling should not invalidate DOM layout when the label is unchanged.
  if (element.textContent !== text) element.textContent = text
  if (className !== undefined && element.className !== className) element.className = className
}

/**
 * Show and wire up mechanic-1 HTML HUD.
 * state is passed by reference so pct-button handlers can mutate troopPercent directly.
 */
export function showHud(side: Side, isOffline: boolean, state: GameState): void {
  clearArtilleryHud()
  const panel = document.getElementById('troop-panel')!
  panel.style.display = 'flex'
  panel.querySelectorAll<HTMLButtonElement>('.pct-btn').forEach(btn => {
    btn.onclick = () => {
      const pct = parseInt(btn.dataset.pct ?? '100', 10)
      state.troopPercent = pct
      panel.querySelectorAll('.pct-btn').forEach(b => b.classList.remove('active'))
      btn.classList.add('active')
    }
  })

  const topBar = document.getElementById('top-bar')!
  topBar.style.display = 'flex'
  updateArtilleryHud(state, side)

  const oppSide: Side = side === 'blue' ? 'red' : 'blue'
  document.getElementById('top-opp-troops')!.style.color  = oppSide === 'red' ? '#f77' : '#4af'
  document.getElementById('bottom-my-troops')!.style.color = side  === 'blue' ? '#4af' : '#f77'
  const ownScore = document.querySelector<HTMLElement>('.battle-score.own')
  const enemyScore = document.querySelector<HTMLElement>('.battle-score.enemy')
  if (ownScore) ownScore.style.color = side === 'blue' ? '#75c7ff' : '#ff9388'
  if (enemyScore) enemyScore.style.color = oppSide === 'blue' ? '#75c7ff' : '#ff9388'

  document.getElementById('opponent-status-name')!.toggleAttribute('data-no-translate', !isOffline)
  if (isOffline) {
    document.getElementById('opponent-status-name')!.textContent = 'Бот'
    document.getElementById('opponent-status-dot')!.className   = 'online'
    document.getElementById('opponent-leave-btn')!.style.display = 'none'
  }
}

export function hideHud(): void {
  clearArtilleryHud()
  document.getElementById('troop-panel')!.style.display = 'none'
  document.getElementById('top-bar')!.style.display     = 'none'
}

export function updateHud(state: GameState, side: Side): void {
  // Timer
  const challenge = state.match.scenario
  const clock = challenge?.objective === 'timed' ? Math.max(0,Math.ceil(challenge.timeLimitSeconds! - state.gameTime)) : Math.floor(state.gameTime)
  const mins = Math.floor(clock / 60)
  const secs = clock % 60
  updateLabel('top-timer', `${mins}:${secs.toString().padStart(2, '0')}`)
  for(const [id,s] of [['my',side],['opp',side==='blue'?'red':'blue']] as const){
    const wrap=document.getElementById(`${id}-reserve-wrap`);if(wrap){wrap.hidden=state.match.battleLimits!==1&&!state.match.scenario;wrap.parentElement?.classList.toggle('has-reserve',!wrap.hidden)}
    const el=document.getElementById(`score-${id}-reserve`);if(el&&(state.match.battleLimits===1||state.match.scenario)){const left=reinforcementRemaining(state,s);el.textContent=String(left);el.title=left?'Остаток пополнений из '+(state.match.scenario?.reserves[s]??trainingReserve(state.match))+' за весь бой':'Резерв исчерпан: новых пополнений не будет'}
  }

  // Opponent
  const oppSide: Side = side === 'blue' ? 'red' : 'blue'
  const opponent = armyStrength(state, oppSide)
  updateLabel('top-opp-troops', String(opponent.total))
  updateLabel('score-opp-base', String(opponent.bases))
  updateLabel('score-opp-field', String(opponent.field))

  const oppArt = oppSide === 'red' ? state.redArt : state.blueArt
  updateLabel('top-opp-art', !oppArt.visible ? '—' : oppArt.hp <= 0 ? '×' : '●',
    oppArt.visible && oppArt.hp > 0 ? 'art-observed' : '')

  // My side
  const own = armyStrength(state, side)
  updateLabel('bottom-my-troops', String(own.total))
  updateLabel('score-my-total', String(own.total))
  updateLabel('score-my-base', String(own.bases))
  updateLabel('score-my-field', String(own.field))

  const myReload = side === 'blue' ? state.blueArtReload : state.redArtReload
  const art = side === 'blue' ? state.blueArt : state.redArt
  const unavailable = art.hp <= 0 || art.suppressed || art.moving || art.redeployTimer > 0
  updateLabel('bottom-my-art', art.hp <= 0 ? '×' : unavailable ? '—' : myReload > 0 ? `${Math.ceil(myReload)}s` : '●',
    unavailable || myReload > 0 ? 'art-reloading' : 'art-ready')
  updateArtilleryHud(state, side)
}
