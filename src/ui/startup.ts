/** Keep the account screen until the first scene has actually mounted. */
export async function runStartup(start: () => Promise<void>, timeoutMs = 20_000): Promise<void> {
  const gate = document.getElementById('auth-gate')!
  const button = document.getElementById('auth-google-btn') as HTMLButtonElement
  const status = document.getElementById('auth-status')!
  gate.style.display = 'flex'
  button.disabled = true
  button.textContent = 'ОТКРЫВАЕМ ЛОББИ…'
  status.dataset.state = 'busy'
  status.textContent = 'Вход выполнен. Загружаем игру…'

  const retry = () => window.location.reload()
  const showError = (message: string) => {
    gate.style.display = 'flex'
    status.dataset.state = 'error'
    status.textContent = message
    button.disabled = false
    button.textContent = 'ПОВТОРИТЬ ЗАПУСК'
    button.addEventListener('click', retry, { once: true })
  }
  const timer = window.setTimeout(() => {
    showError('Игра загружается слишком долго. Можно повторить запуск.')
  }, timeoutMs)
  try {
    await start()
    button.removeEventListener('click', retry)
    gate.style.display = 'none'
  } catch (error) {
    console.error('[startup] Lobby failed to open', error)
    showError('Не удалось открыть игру. Нажмите «Повторить запуск».')
  } finally {
    window.clearTimeout(timer)
  }
}
