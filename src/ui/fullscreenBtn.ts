const ICON_EXPAND = `<svg viewBox="0 0 24 24" fill="none" stroke="#4aaeff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <polyline points="15 3 21 3 21 9"/>
  <polyline points="9 21 3 21 3 15"/>
  <line x1="21" y1="3" x2="14" y2="10"/>
  <line x1="3" y1="21" x2="10" y2="14"/>
</svg>`

const ICON_COMPRESS = `<svg viewBox="0 0 24 24" fill="none" stroke="#4aaeff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <polyline points="4 14 10 14 10 20"/>
  <polyline points="20 10 14 10 14 4"/>
  <line x1="10" y1="14" x2="3" y2="21"/>
  <line x1="21" y1="3" x2="14" y2="10"/>
</svg>`

let initialized = false

function updateIcon(): void {
  const btn = document.getElementById('fullscreen-btn')!
  btn.innerHTML = document.fullscreenElement ? ICON_COMPRESS : ICON_EXPAND
}

function init(): void {
  if (initialized) return
  initialized = true

  const btn = document.getElementById('fullscreen-btn')!
  updateIcon()

  btn.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    } else {
      void document.exitFullscreen()
    }
  })

  document.addEventListener('fullscreenchange', updateIcon)
}

export function showButton(): void {
  // Fullscreen API unavailable (iOS) or already running as installed PWA
  if (!document.fullscreenEnabled) return
  if (window.matchMedia('(display-mode: fullscreen)').matches) return
  if (window.matchMedia('(display-mode: standalone)').matches) return
  init()
  document.getElementById('fullscreen-btn')!.style.display = 'flex'
}

export function hideButton(): void {
  document.getElementById('fullscreen-btn')!.style.display = 'none'
}
