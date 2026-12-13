import {INBOX_COUNTS,messengerInboxEntries,refreshMessengerUnread} from './messengerUnread'
import { auth } from '../firebase/config'
import { INSTITUTION_CONTACTS, institutionPortrait } from './institutionContact'
import { escapeHtml } from './commandUi'
import { institutionBattleCaption } from './institutionMessageCard'
import { INBOX_ACTIVITY, advanceInboxReceipt, canPresentInboxNotice, latestUnreadInstitution, readInboxReceipts, type InstitutionInboxEntry, type InboxReceipts } from './inboxState'
import './serviceReviewNotice.css'

/** Notices are previews of saved messages, and the lobby is the only delivery surface. */
export function installServiceReviewNotice(): void {
  let scene: string | null = null, notice: HTMLElement | undefined
  let owner = auth.currentUser?.uid, entries: InstitutionInboxEntry[] = [], memoryReceipts: InboxReceipts = {}
  let displayed: ReturnType<typeof latestUnreadInstitution>
  const remove = () => { notice?.remove(); notice = undefined; displayed = undefined }
  const eligible = () => canPresentInboxNotice(scene, !!document.querySelector('[role="dialog"],.br-messenger,.institution-messenger'), document.hidden)
  function resetOwner(): boolean {
    const current = auth.currentUser?.uid
    if (current !== owner) { owner = current; entries = []; memoryReceipts = {}; remove() }
    return !!owner
  }
  function render(): void {
    if (!resetOwner() || !eligible()) { if (notice) remove(); return }
    let receipts = readInboxReceipts(owner!)
    for(const [role,read] of Object.entries(memoryReceipts))if(read)receipts=advanceInboxReceipt(receipts,role,read)
    const next = latestUnreadInstitution(entries, receipts)
    if (!next) { if (notice) remove(); return }
    if (notice && displayed?.message.id === next.message.id && displayed.institution === next.institution) return
    remove(); displayed = next
    const contact = INSTITUTION_CONTACTS[next.institution]
    notice = document.createElement('aside')
    notice.className = 'service-review-notice'
    notice.setAttribute('role', 'status')
    notice.setAttribute('aria-label', `Новое сообщение: ${contact.title}`)
    const caption = institutionBattleCaption(next.message)
    notice.innerHTML = `<div class="service-notice-sender"><span class="service-notice-portrait">${institutionPortrait(next.institution)}</span><div><span class="service-notice-kicker">Входящее сообщение</span><strong>${escapeHtml(contact.title)}</strong></div><span class="service-notice-signal" aria-hidden="true"></span></div>${next.message.card?.title?`<h3 class="service-notice-subject">${escapeHtml(next.message.card.title)}</h3>`:''}${caption?`<div class="service-notice-battle">${escapeHtml(caption)}</div>`:''}<p>${escapeHtml(next.message.text)}</p><div class="service-notice-actions"><button type="button" data-review-open>Открыть чат <span aria-hidden="true">›</span></button><button type="button" data-review-dismiss>Позже</button></div>`
    const acknowledge = () => {
      if (!owner || auth.currentUser?.uid !== owner) { resetOwner(); return }
      memoryReceipts = advanceInboxReceipt(memoryReceipts, next.institution, next.message)
      remove()
    }
    notice.querySelector<HTMLButtonElement>('[data-review-open]')!.addEventListener('click', async event => {
      const button=event.currentTarget as HTMLButtonElement,requestedOwner=owner
      button.disabled=true;button.textContent='Открываем чат…'
      try{
        const {openInstitutionMessenger}=await import('./institutionMessenger')
        if(auth.currentUser?.uid!==requestedOwner||displayed?.message.id!==next.message.id||!eligible())return
        acknowledge();openInstitutionMessenger(next.institution)
      }catch{button.disabled=false;button.textContent='Повторить открытие чата'}
    })
    notice.querySelector('[data-review-dismiss]')!.addEventListener('click', () => { memoryReceipts = advanceInboxReceipt(memoryReceipts, next.institution, next.message); remove(); render() })
    document.body.append(notice)
  }
  async function refresh(): Promise<void> { await refreshMessengerUnread() }
  window.addEventListener(INBOX_COUNTS,()=>{resetOwner();entries=messengerInboxEntries();render()})
  window.addEventListener('combat:scene-changed', event => {
    scene = (event as CustomEvent<{ scene: string | null }>).detail.scene
    render()
  })
  window.addEventListener('combat:service-review-created', event => {
    const detail = (event as CustomEvent<{ uid?: string }>).detail
    if (detail?.uid === auth.currentUser?.uid) void refresh()
  })
  window.addEventListener(INBOX_ACTIVITY, event => {
    const detail = (event as CustomEvent<{ owner: string; institution: InstitutionInboxEntry['institution']; read: { at: number; id: string } }>).detail
    if (detail?.owner === owner && detail.institution && detail.read) memoryReceipts = advanceInboxReceipt(memoryReceipts, detail.institution, detail.read)
    render()
  })
  document.addEventListener('visibilitychange', () => { render(); if (!document.hidden) void refresh() })
  window.addEventListener('online', () => { void refresh() })
  // Dialogs can be opened directly from the lobby without a scene transition.
  new MutationObserver(() => { render() }).observe(document.body, { childList: true })
}
