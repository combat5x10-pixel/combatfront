export const VIEWPORT_SETTLED = 'combat:viewport-settled'

/** A keyboard can leave stale visualViewport offsets on iOS. Game frames are
 * anchored to the layout origin; only the visible size participates in fitting. */
export function lockedViewportSize(width: number, height: number,
  visual?: { width: number; height: number; scale: number } | null) {
  const scale = visual && Number.isFinite(visual.scale) && visual.scale > 0 ? visual.scale : 1
  const fit = (layout: number, visible?: number) => Math.max(1,
    visible && Number.isFinite(visible) ? Math.min(layout, visible * scale) : layout)
  return { width: fit(width, visual?.width), height: fit(height, visual?.height) }
}

export function readGameViewport() {
  return lockedViewportSize(window.innerWidth, window.innerHeight, window.visualViewport)
}

/** Installed before login. Scrollable dialogs retain one-finger scrolling;
 * multi-touch never changes the scale or origin of the application shell. */
export function installViewportLock(): void {
  const editing = () => document.activeElement instanceof HTMLElement &&
    (document.activeElement.matches('input, textarea, select') || document.activeElement.isContentEditable)
  const prevent = (event: Event) => { if (event.cancelable) event.preventDefault() }
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(name, prevent, { passive: false })
  }
  for (const name of ['touchstart', 'touchmove'] as const) {
    document.addEventListener(name, event => {
      if (event.touches.length > 1) prevent(event)
    }, { passive: false, capture: true })
  }
  document.addEventListener('wheel', event => {
    if (event.ctrlKey) prevent(event)
  }, { passive: false })

  let frame = 0
  const settle = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (!editing() && (window.scrollX || window.scrollY)) window.scrollTo(0, 0)
      window.dispatchEvent(new Event(VIEWPORT_SETTLED))
    })
  }
  let keyboardTimers: number[] = []
  document.addEventListener('focusout', () => {
    keyboardTimers.forEach(clearTimeout)
    // WebKit reports keyboard dismissal in several layout passes.
    keyboardTimers = [0, 120, 400].map(delay => window.setTimeout(settle, delay))
  })
  window.addEventListener('pageshow', settle)
  window.addEventListener('orientationchange', settle)
  window.addEventListener('combat:scene-changed', settle)
  window.addEventListener('scroll', settle, { passive: true })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) settle() })
}
