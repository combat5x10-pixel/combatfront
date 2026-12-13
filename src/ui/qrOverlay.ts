import {activateModalFocus} from './modalFocus'

let initialized = false
let requestId = 0
let buttonUrl:string|undefined
let releaseFocus:(()=>void)|undefined

function init(): void {
  if (initialized) return
  initialized = true

  document.getElementById('qr-btn')!.addEventListener('click', () => {
    void show(buttonUrl).catch(()=>{const label=document.getElementById('qr-url-text');if(label)label.textContent='Не удалось построить QR-код. Повторите или скопируйте ссылку.'})
  })

  document.getElementById('qr-close-btn')!.addEventListener('click', hide)

  document.getElementById('qr-overlay')!.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) hide()
  })
}

export async function show(url: string = window.location.href): Promise<void> {
  init()
  const currentRequest = ++requestId
  const canvas = document.getElementById('qr-canvas') as HTMLCanvasElement
  // The QR encoder loads with the invitation, not with every lobby visit.
  const {default: QRCode} = await import('qrcode')
  await QRCode.toCanvas(canvas, url, {
    width: 280,
    margin: 2,
    color: { dark: '#000000', light: '#ffffff' },
  })
  // A scene transition may close the overlay while the QR is still rendering.
  // Do not let the stale async completion reopen an input-blocking layer.
  if (currentRequest !== requestId) return
  ;(document.getElementById('qr-url-text') as HTMLElement).textContent = url
  const overlay=document.getElementById('qr-overlay')!
  overlay.style.display='flex'
  releaseFocus?.();releaseFocus=activateModalFocus(overlay,{label:'Приглашение в бой',onClose:hide})
}

export function hide(): void {
  requestId++
  releaseFocus?.();releaseFocus=undefined
  document.getElementById('qr-overlay')!.style.display = 'none'
}

export function showButton(url?:string): void {
  buttonUrl=url
  init()
  document.getElementById('qr-btn')!.style.display = 'flex'
}

export function hideButton(): void {
  buttonUrl=undefined
  document.getElementById('qr-btn')!.style.display = 'none'
}
