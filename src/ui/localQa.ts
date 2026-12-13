export function localQaScreen(): string | null {
  const host = window.location.hostname
  const localDev = import.meta.env?.DEV && (host === 'localhost' || host === '127.0.0.1')
  if (host !== 'terminal.local' && !localDev) return null
  return new URLSearchParams(window.location.search).get('qa')
}

export function isLocalQa(): boolean {
  return localQaScreen() !== null
}
