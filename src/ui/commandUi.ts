import './commandUi.css'
import './lobbyReadability.css'
import { getLocale,setLocale,t,localeTag,registerPluralForms } from '../i18n'

export type CommandTab = 'lobby' | 'championship' | 'campaign' | 'battles' | 'profile' | null

const commandDestinations = ['championship','campaign','battles','profile'] as const
const commandLabels:Record<Exclude<CommandTab,null>,string> = {lobby:'Лобби',championship:'Чемпионат',campaign:'Кампания',battles:'Бои',profile:'Профиль'}

/** Keep four destinations, replacing the current section with the way home. */
export function commandNavigationItems(activeTab:Exclude<CommandTab,null>):Array<Exclude<CommandTab,null>> {
  return commandDestinations.map(tab=>tab===activeTab?'lobby':tab)
}

export function navigateCommandTab(manager:{goTo(name:string,data?:unknown):Promise<void>}|null|undefined,tab:Exclude<CommandTab,null>):Promise<void>|undefined {
  return tab==='championship'?manager?.goTo('academy',{section:'championship'}):manager?.goTo(tab)
}

/** Changing language is a preference update, never a scene or match restart. */
export function mountLanguageSelector(shell:HTMLElement,signal:AbortSignal):void {
  const header=shell.querySelector('.command-header')
  if(!header||signal.aborted)return
  const select=document.createElement('select')
  select.id='command-language';select.className='command-language';select.dataset.noTranslate=''
  select.innerHTML='<option value="ru" lang="ru">RU</option><option value="uk" lang="uk">УКР</option><option value="en" lang="en">EN</option>'
  bindLanguageSelector(select,signal)
  header.append(select)
}

/** Shared by the public entry screen and the signed-in lobby. */
export function bindLanguageSelector(select:HTMLSelectElement,signal:AbortSignal):void {
  if(signal.aborted)return
  const refresh=()=>{select.value=getLocale();select.setAttribute('aria-label',t('Язык игры'));select.title=t('Язык игры')}
  refresh()
  select.addEventListener('change',async()=>{
    const locale=select.value
    if(locale!=='ru'&&locale!=='uk'&&locale!=='en')return
    select.disabled=true;select.setAttribute('aria-busy','true')
    try{await setLocale(locale)}catch{refresh()}
    finally{if(!signal.aborted){select.disabled=false;select.removeAttribute('aria-busy');refresh()}}
  },{signal})
  window.addEventListener('combat:locale-changed',refresh,{signal})
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  })[character] ?? character)
}

export function showCommandScreen(
  content: string,
  activeTab: CommandTab,
  onNavigate?: (tab: Exclude<CommandTab, null>) => void,
): HTMLElement {
  const shell = document.getElementById('command-ui')!
  document.body.classList.add('command-ui-active')
  shell.innerHTML = `
    <div class="command-scroll">
      <main class="command-page">${content}</main>
    </div>
    ${activeTab ? `
      <nav class="command-nav" aria-label="${escapeHtml(t('Основная навигация'))}">
        ${commandNavigationItems(activeTab).map(tab=>`<button type="button" data-command-tab="${tab}">${escapeHtml(t(commandLabels[tab]))}</button>`).join('')}
      </nav>
    ` : ''}
  `
  shell.style.display = 'block'
  shell.dataset.active = activeTab ?? 'detail'
  shell.querySelectorAll<HTMLButtonElement>('[data-command-tab]').forEach(button => {
    button.addEventListener('click', () => {
      const tab = button.dataset.commandTab as Exclude<CommandTab, null>
      onNavigate?.(tab)
    })
  })
  return shell
}

export function hideCommandScreen(): void {
  const shell = document.getElementById('command-ui')!
  document.body.classList.remove('command-ui-active')
  shell.style.display = 'none'
  shell.innerHTML = ''
  delete shell.dataset.active
}

export function commandHeader(kicker = 'КОМБАТ', status = ''): string {
  return `
    <header class="command-header">
      <span>${escapeHtml(kicker)}</span>
      ${status ? `<span class="command-header-status">${escapeHtml(status)}</span>` : ''}
    </header>
  `
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0))
  const minutes = Math.floor(safe / 60)
  return `${minutes}:${String(safe % 60).padStart(2, '0')}`
}

export function formatBattleDate(timestamp: number): string {
  const date = new Date(timestamp)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  const time = date.toLocaleTimeString(localeTag(), { hour: '2-digit', minute: '2-digit' })
  if (sameDay) return `Сегодня, ${time}`
  return date.toLocaleDateString(localeTag(), { day: '2-digit', month: '2-digit', year: 'numeric' }) + `, ${time}`
}

export function pluralRu(value: number, one: string, few: string, many: string): string {
  // Preserve canonical text in composed UI strings. The presentation
  // translator selects English forms at the final text boundary.
  registerPluralForms(one,few,many)
  const integer = Math.abs(Math.trunc(value))
  const lastTwo = integer % 100
  if (lastTwo >= 11 && lastTwo <= 14) return many
  const last = integer % 10
  if (last === 1) return one
  if (last >= 2 && last <= 4) return few
  return many
}
