import { escapeHtml } from './commandUi'

interface DialogButton { text: string; action: () => void; secondary?: boolean }
export function campaignDialog(options: { title: string; eyebrow?: string; content: string; buttons?: DialogButton[]; onClose?: () => void; dismissible?: boolean; className?: string }): () => void {
  const dialog = document.createElement('dialog')
  dialog.className = `campaign-dialog ${options.className ?? ''}`
  dialog.setAttribute('aria-labelledby', 'campaign-dialog-title')
  dialog.innerHTML = `<div class="campaign-dialog-inner">${options.dismissible === false ? '' : '<button class="campaign-dialog-close" aria-label="Закрыть" type="button">×</button>'}
    <p class="campaign-kicker">${escapeHtml(options.eyebrow ?? 'КОМБАТ · КАМПАНИЯ')}</p>
    <h2 id="campaign-dialog-title">${escapeHtml(options.title)}</h2>
    <div class="campaign-dialog-content">${options.content}</div>
    <div class="campaign-dialog-actions">${(options.buttons ?? []).map((button, i) => `<button type="button" data-dialog-action="${i}" class="campaign-action ${button.secondary ? 'secondary' : ''}">${escapeHtml(button.text)}</button>`).join('')}</div></div>`
  document.body.append(dialog)
  let disposed = false
  const close = (): void => {
    if (disposed) return
    disposed = true
    dialog.close()
    dialog.remove()
    options.onClose?.()
  }
  dialog.querySelector('.campaign-dialog-close')?.addEventListener('click', close)
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (options.dismissible !== false) close() })
  dialog.addEventListener('click', event => { if (event.target === dialog && options.dismissible !== false) close() })
  dialog.querySelectorAll<HTMLButtonElement>('[data-dialog-action]').forEach(button => {
    button.addEventListener('click', () => { close(); options.buttons?.[Number(button.dataset.dialogAction)].action() })
  })
  dialog.showModal()
  return close
}
