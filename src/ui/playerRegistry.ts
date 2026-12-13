import { localeTag } from '../i18n'
import { auth } from '../firebase/config'
import { getPlayerRegistry, syncOwnPlayerRegistry, type PlayerRegistry, type RegistryMode, type RegistrySort, type RegistryRow } from '../game/playerRegistry'
import { escapeHtml } from './commandUi'
import './playerRegistry.css'

const sorts: Record<RegistrySort, { title: string; unit: string; detail: string }> = {
  battles: { title: 'Бои', unit: 'боёв', detail: 'Все завершённые и прерванные бои выбранного режима.' },
  victories: { title: 'Победы', unit: 'побед', detail: 'Победы в выбранном режиме.' },
  defeats: { title: 'Поражения', unit: 'поражений', detail: 'Поражения в выбранном режиме.' },
  ownLosses: { title: 'Свои потери', unit: 'юнитов', detail: 'Суммарные потери своих войск. В настройках можно поставить меньшие потери первыми.' },
  enemyLosses: { title: 'Поражено противников', unit: 'юнитов', detail: 'Суммарные потери противника.' },
  artilleryEfficiency: { title: 'Арта за бой', unit: 'юнитов / бой', detail: 'Поражённые артиллерией юниты / бои с полной записью артиллерии. Учитываются и бои без выстрелов.' },
  artilleryDamagePerShot: { title: 'Арта за выстрел', unit: 'юнитов / выстрел', detail: 'Поражённые артиллерией юниты / все выстрелы в боях с полной записью.' },
  artilleryCasualties: { title: 'Арта: всего поражено', unit: 'юнитов', detail: 'Суммарное число юнитов, поражённых артиллерией.' },
  enemyGunsNeutralized: { title: 'Орудия противника', unit: 'орудий', detail: 'Орудия противника, выведенные из строя любым способом.' },
}
const modeNames: Record<RegistryMode, string> = { online: 'Комбат', training: 'Учебный', brigade: 'Комбриг' }
const number = (n: number | null, decimals = 0) => n === null ? '—' : n.toLocaleString(localeTag(), { maximumFractionDigits: decimals })
const metricValue = (row: RegistryRow, sort: RegistrySort) => number(row[sort], sort === 'artilleryEfficiency' || sort === 'artilleryDamagePerShot' ? 1 : 0)
const playerName = (row: RegistryRow) => row.displayName?.trim() || 'Командир'
const playerInitials = (row: RegistryRow) => playerName(row).split(/\s+/).slice(0, 2).map(part => [...part][0]).join('').toLocaleUpperCase('ru-RU')

export const playerRegistryMarkup = () => '<section class="player-registry" aria-label="Рейтинг командиров"></section>'

/** One selected metric per ranked row. The complete record belongs in the player sheet. */
export function mountPlayerRegistry(shell: HTMLElement, signal: AbortSignal): void {
  const root = shell.matches('.player-registry') ? shell : shell.querySelector<HTMLElement>('.player-registry')
  if (!root) return
  const view = root
  const ownerUid = auth.currentUser?.uid
  let mode: RegistryMode = 'online', sort: RegistrySort = 'battles', direction: 'asc' | 'desc' = 'desc', page = 0, q = ''
  let searchDraft = ''
  let scope:'all'|'verified'='all'
  let data: PlayerRegistry | null = null, busy = false, error = '', syncing = false, syncFailed = false, searchOpen = false, sequence = 0
  let sheet: 'sort' | 'player' | null = null, selectedPlayer: RegistryRow | null = null
  let migrationTimer: ReturnType<typeof setTimeout> | undefined
  let sheetReturnFocus = ''
  const alive = () => !signal.aborted && auth.currentUser?.uid === ownerUid
  const availableSorts = () => (Object.keys(sorts) as RegistrySort[]).filter(key => mode !== 'brigade' || ['battles', 'victories', 'defeats'].includes(key))
  const playerSheet = (row: RegistryRow) => `<div class="registry-player-identity"><div class="registry-avatar large" aria-hidden="true">${escapeHtml(playerInitials(row))}</div><div><span class="profile-eyebrow">${modeNames[mode]}</span><h3 id="registry-sheet-title">${escapeHtml(playerName(row))}</h3>${row.uid === ownerUid ? '<span class="registry-you">Это вы</span>' : ''}</div></div>
    <div class="registry-player-stats">${(['battles', 'victories', 'defeats'] as const).map(key => `<div><strong>${number(row[key])}</strong><span>${sorts[key].title}</span></div>`).join('')}</div>
    ${mode !== 'brigade' ? `<div class="registry-player-details">${(['ownLosses', 'enemyLosses', 'artilleryEfficiency', 'artilleryDamagePerShot', 'artilleryCasualties', 'enemyGunsNeutralized'] as const).map(key => `<div><span>${sorts[key].title}</span><strong>${metricValue(row, key)}</strong></div>`).join('')}</div><p class="registry-footnote">Артиллерия измерена в ${number(row.artilleryMeasuredBattles)} из ${number(row.battles)} боёв. Прочерк — данных пока нет.</p>` : ''}
    ${!row.historySynced ? '<p class="registry-footnote">История этого командира ещё дополняется.</p>' : ''}`
  const sheetMarkup = () => !sheet ? '' : `<dialog class="profile-sheet registry-sheet" aria-labelledby="registry-sheet-title"><div class="profile-sheet-handle" aria-hidden="true"></div><button type="button" class="profile-icon-button profile-sheet-close" data-registry-close-sheet aria-label="Закрыть">×</button>${sheet === 'player' && selectedPlayer ? playerSheet(selectedPlayer) : `<span class="profile-eyebrow">Рейтинг · ${modeNames[mode]}</span><h3 id="registry-sheet-title">Сравнить командиров</h3><div class="registry-sort-options">${availableSorts().map(key => `<button type="button" data-registry-sort="${key}" class="${key === sort ? 'selected' : ''}" aria-pressed="${key === sort}"><span>${sorts[key].title}</span><span aria-hidden="true">${key === sort ? '●' : '○'}</span></button>`).join('')}</div><button type="button" class="registry-direction" data-registry-direction><span>${direction === 'desc' ? '↓ Больше сначала' : '↑ Меньше сначала'}</span><span>Изменить</span></button>`}</dialog>`
  function render(): void {
    if (!alive()) return
    // A background refresh must not rebuild a sheet while the player reads it.
    if (sheet && view.querySelector<HTMLDialogElement>('dialog')?.open) return
    const activeSearch = view.querySelector<HTMLInputElement>('[name="q"]')
    const restoreSearch = activeSearch === document.activeElement
    const caretStart = activeSearch?.selectionStart ?? null, caretEnd = activeSearch?.selectionEnd ?? null
    const total = data?.total ?? 0, pages = Math.max(1, Math.ceil(total / (data?.pageSize ?? 25)))
    const rows = data?.rows ?? []
    view.innerHTML = `<div class="profile-mode-chips" role="group" aria-label="Режим рейтинга">${(Object.keys(modeNames) as RegistryMode[]).map(key => `<button type="button" data-registry-mode="${key}" class="${mode === key ? 'active' : ''}" aria-pressed="${mode === key}">${modeNames[key]}</button>`).join('')}</div>
      <div class="registry-toolbar"><button class="registry-sort-trigger" type="button" data-registry-sort-sheet aria-label="Изменить показатель рейтинга"><span>${sorts[sort].title}</span><span aria-hidden="true">${direction === 'desc' ? '↓' : '↑'}⌄</span></button><button type="button" class="profile-icon-button" data-registry-search-toggle aria-expanded="${searchOpen}" aria-label="Найти командира"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg></button><button type="button" class="profile-icon-button" data-registry-refresh aria-label="Обновить рейтинг" ${syncing ? 'disabled' : ''}>↻</button></div>
      ${searchOpen ? `<form class="registry-search" data-registry-search><input name="q" type="search" maxlength="80" value="${escapeHtml(searchDraft)}" autocomplete="off" placeholder="Имя командира" aria-label="Имя командира"><button type="submit">Найти</button></form>` : ''}
      <div class="registry-toolbar" role="group" aria-label="Источник результатов"><button class="registry-sort-trigger" data-registry-scope="all" aria-pressed="${scope==='all'}">Личная статистика</button><button class="registry-sort-trigger" data-registry-scope="verified" aria-pressed="${scope==='verified'}">Подтверждённые бои</button></div>
      <div class="registry-list-caption"><span>${q ? 'Результаты поиска' : 'Командиры'}${data ? ` · ${number(total)}` : ''}</span><span>${sorts[sort].unit}</span></div>
      <div class="registry-status ${error ? 'is-error' : ''}" role="status" aria-live="polite">${escapeHtml(error || (busy && !data ? 'Загружаем рейтинг…' : syncing ? 'Обновляем вашу историю…' : data?.migrating ? 'Добавляем архивные бои…' : syncFailed ? 'Ваша история обновится при восстановлении связи.' : ''))}</div>
      <div class="registry-ranked-list" aria-busy="${busy}">${rows.length ? rows.map((row, i) => {
        const place = page * (data?.pageSize ?? 25) + i + 1, self = row.uid === ownerUid
        return `<button type="button" class="registry-ranked-row ${self ? 'is-self' : ''}" data-registry-player="${i}" aria-label="${escapeHtml(playerName(row))}, ${sorts[sort].title}: ${metricValue(row, sort)}"><span class="registry-place ${!q && direction === 'desc' && !['ownLosses', 'defeats'].includes(sort) && place <= 3 ? `place-${place}` : ''}">${place}</span><span class="registry-avatar" aria-hidden="true">${escapeHtml(playerInitials(row))}</span><span class="registry-player-name"><span data-no-translate>${escapeHtml(playerName(row))}</span>${self ? '<small>Вы</small>' : ''}</span><strong class="registry-value">${metricValue(row, sort)}</strong><span class="registry-row-chevron" aria-hidden="true">›</span></button>`
      }).join('') : !busy ? `<div class="profile-panel-empty"><span class="profile-empty-icon" aria-hidden="true">⌕</span><h3>${q ? 'Командир не найден' : scope==='verified'?'Подтверждённых результатов пока нет':'Статистика ещё формируется'}</h3><p>${q ? 'Попробуйте другое имя.' : scope==='verified'?'Локальные бои и импортированная история доступны в личной статистике.':'После первых боёв здесь появятся командиры и их результаты.'}</p>${q ? '<button type="button" class="profile-text-button" data-registry-clear-search>Показать всех</button>' : ''}</div>` : '<div class="registry-skeleton" aria-hidden="true"></div>'.repeat(5)}</div>
      ${pages > 1 ? `<div class="registry-pagination"><button type="button" data-registry-page="prev" aria-label="Предыдущая страница" ${page === 0 || busy ? 'disabled' : ''}>‹</button><span>${page + 1} / ${pages}</span><button type="button" data-registry-page="next" aria-label="Следующая страница" ${page + 1 >= pages || busy ? 'disabled' : ''}>›</button></div>` : ''}
      <details class="registry-method"><summary>Как считается показатель</summary><p>${sorts[sort].detail}</p>${data?.notice ? `<p>${escapeHtml(data.notice)}</p>` : ''}${mode !== 'brigade' ? '<p>Старые и неполные измерения не считаются нулём.</p>' : ''}</details>${sheetMarkup()}`
    if (restoreSearch) {
      const input = view.querySelector<HTMLInputElement>('[name="q"]')
      input?.focus({ preventScroll: true })
      if (caretStart !== null && caretEnd !== null) input?.setSelectionRange(caretStart, caretEnd)
    }
    const dialog = view.querySelector<HTMLDialogElement>('dialog')
    if (dialog) {
      dialog.showModal()
      dialog.addEventListener('cancel', event => { event.preventDefault(); closeSheet() }, { once: true })
      dialog.addEventListener('click', event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeSheet() } })
    }
  }
  function closeSheet(): void { sheet = null; view.querySelector<HTMLDialogElement>('dialog')?.close(); render(); if (sheetReturnFocus) view.querySelector<HTMLElement>(sheetReturnFocus)?.focus(); sheetReturnFocus = ''; if (data?.migrating && !busy) void load() }
  function openSheet(kind: 'sort' | 'player', trigger: HTMLElement): void { sheetReturnFocus = kind === 'sort' ? '[data-registry-sort-sheet]' : `[data-registry-player="${trigger.dataset.registryPlayer}"]`; sheet = kind; render() }
  async function load(): Promise<void> {
    if (!alive()) return
    const current = ++sequence
    if (migrationTimer) clearTimeout(migrationTimer)
    busy = true; error = ''; render()
    try {
      const result = await getPlayerRegistry({ mode, sort, direction, page, q,scope }, signal)
      if (!alive() || current !== sequence) return
      if (page > 0 && result.rows.length === 0) { page = Math.max(0, Math.ceil(result.total / result.pageSize) - 1); void load(); return }
      data = result
      if (result.migrating) migrationTimer = setTimeout(() => { if (!sheet) void load() }, 1500)
    } catch (e) { if (alive() && current === sequence) error = e instanceof Error ? e.message : 'Не удалось загрузить рейтинг.' }
    finally { if (alive() && current === sequence) { busy = false; render() } }
  }
  async function refresh(): Promise<void> {
    if (!alive() || syncing) return
    syncing = true; syncFailed = false; render()
    // Rankings remain usable while this account's history synchronizes.
    void load()
    try { await syncOwnPlayerRegistry() } catch { syncFailed = true }
    if (!alive()) return
    syncing = false; await load()
  }
  view.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button')
    if (!button || !view.contains(button)) return
    if (button.hasAttribute('data-registry-close-sheet')) { closeSheet(); return }
    if(button.dataset.registryScope){scope=button.dataset.registryScope==='verified'?'verified':'all';page=0;data=null;void load();return}
    if (button.dataset.registryMode) { mode = button.dataset.registryMode as RegistryMode; if (!availableSorts().includes(sort)) sort = 'battles'; page = 0; data = null; void load(); return }
    if (button.hasAttribute('data-registry-sort-sheet')) { openSheet('sort', button); return }
    if (button.dataset.registrySort) { sort = button.dataset.registrySort as RegistrySort; sheet = null; page = 0; data = null; void load(); return }
    if (button.hasAttribute('data-registry-direction')) { direction = direction === 'desc' ? 'asc' : 'desc'; sheet = null; page = 0; data = null; void load(); return }
    if (button.hasAttribute('data-registry-search-toggle')) { searchOpen = !searchOpen; render(); if (searchOpen) view.querySelector<HTMLInputElement>('[name="q"]')?.focus(); return }
    if (button.hasAttribute('data-registry-clear-search')) { q = ''; searchDraft = ''; page = 0; data = null; void load(); return }
    if (button.dataset.registryPlayer !== undefined) { selectedPlayer = data?.rows[Number(button.dataset.registryPlayer)] ?? null; if (selectedPlayer) openSheet('player', button); return }
    if (button.dataset.registryPage) { page += button.dataset.registryPage === 'next' ? 1 : -1; void load(); return }
    if (button.hasAttribute('data-registry-refresh')) void refresh()
  }, { signal })
  view.addEventListener('input', event => { const input = event.target as HTMLInputElement; if (input.name === 'q') searchDraft = input.value }, { signal })
  view.addEventListener('submit', event => {
    const form = event.target as HTMLFormElement
    if (!form.matches('[data-registry-search]')) return
    event.preventDefault(); q = (new FormData(form).get('q') as string).trim(); searchDraft = q; page = 0; data = null; void load()
  }, { signal })
  signal.addEventListener('abort', () => { if (migrationTimer) clearTimeout(migrationTimer); view.querySelector<HTMLDialogElement>('dialog')?.close() }, { once: true })
  void refresh()
}
