import {INBOX_COUNTS,messengerUnread} from './messengerUnread'
import type { Institution } from '../game/academy/domain'
import { escapeHtml } from './commandUi'
import { requireLocalePack } from '../i18n'
import { BATTLE_REVIEW_SECTION, INSTITUTION_CONTACTS, institutionPortrait } from './institutionContact'
import './commandContacts.css'

function showContactError(anchor:Element,message:string):void {
  const parent=anchor.closest('.command-header')??anchor
  let notice=parent.nextElementSibling as HTMLElement|null
  if(!notice?.matches('[data-contact-error]')){notice=document.createElement('p');notice.dataset.contactError='';notice.className='command-error';notice.setAttribute('role','status');parent.after(notice)}
  notice.textContent=message
}
function clearContactError(anchor:Element):void {(anchor.closest('.command-header')??anchor).nextElementSibling?.matches('[data-contact-error]')&&(anchor.closest('.command-header')??anchor).nextElementSibling?.remove()}

const messageIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12H9l-5 4V4Z"/><path d="M8 8h8M8 12h6"/></svg>'

/** A consistent entrance to the shared inbox from command screens. */
export function mountCommandMessenger(shell: HTMLElement, signal: AbortSignal): void {
  const header = shell.querySelector('.command-header')
  if (!header || signal.aborted) return
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'command-message-button'
  button.setAttribute('aria-label', 'Сообщения: Академия и бригада')
  button.innerHTML = messageIcon+'<span class="command-message-count" hidden aria-hidden="true"></span>'
  const badge=button.querySelector<HTMLElement>('.command-message-count')!
  const update=()=>{const n=messengerUnread();badge.hidden=n===0;badge.textContent=n>99?'99+':String(n);button.setAttribute('aria-label',n?`Сообщения: ${n} непрочитанных`:'Сообщения: Академия и бригада')}
  update();window.addEventListener(INBOX_COUNTS,update,{signal})
  header.append(button)
  let close: (() => void) | undefined
  button.addEventListener('click', async () => {
    if(button.disabled)return
    clearContactError(button);button.disabled=true;button.setAttribute('aria-busy','true')
    try{
      const [{openBrigadeMessenger}]=await Promise.all([import('./brigadeMessenger'),requireLocalePack('brigade'),requireLocalePack('academy'),requireLocalePack('reports')])
      if(signal.aborted)return
      close?.();close=openBrigadeMessenger()
    }catch{if(!signal.aborted){button.title='Не удалось открыть сообщения. Нажмите ещё раз.';button.setAttribute('aria-label',button.title);showContactError(button,button.title)}}
    finally{button.disabled=false;button.removeAttribute('aria-busy')}
  }, { signal })
  signal.addEventListener('abort', () => close?.(), { once: true })
}

/** Battle review is an Academy section with its own name, not another officer. */
export function institutionEntryMarkup(role: Institution, description: string, section?: 'review'): string {
  const title = section === 'review' ? BATTLE_REVIEW_SECTION.title : INSTITUTION_CONTACTS[role].title
  return `<button type="button" class="command-contact-entry" data-institution-contact="${role}"${section ? ` data-institution-section="${section}"` : ''}>
    <span class="command-contact-symbol ${role}">${institutionPortrait(role)}</span>
    <span class="command-contact-copy"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(description)}</small></span>
    <span class="command-contact-arrow" aria-hidden="true">›</span>
  </button>`
}

export function bindInstitutionEntries(shell: HTMLElement, signal: AbortSignal): void {
  let close: (() => void) | undefined
  shell.querySelectorAll<HTMLButtonElement>('[data-institution-contact]').forEach(button => {
    button.addEventListener('click', async () => {
      const role = button.dataset.institutionContact
      if (button.disabled || role !== 'academy') return
      clearContactError(button);button.disabled=true;button.setAttribute('aria-busy','true')
      try{
        const [{openInstitutionMessenger}]=await Promise.all([import('./institutionMessenger'),requireLocalePack('academy'),requireLocalePack('reports')])
        if(signal.aborted)return
        close?.();close=openInstitutionMessenger(role,button.dataset.institutionSection==='review'?{section:'review'}:{})
      }catch{if(!signal.aborted){button.title='Не удалось открыть чат. Нажмите ещё раз.';showContactError(button,button.title)}}
      finally{button.disabled=false;button.removeAttribute('aria-busy')}
    }, { signal })
  })
  signal.addEventListener('abort', () => close?.(), { once: true })
}
