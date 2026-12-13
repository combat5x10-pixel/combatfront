import type { Scene, SceneCtx } from './scene'

export interface SceneLoadingView {
  loading(): void
  failed(retry: () => void, leave?:()=>void): void
  remove(): void
}

function loadingView(): SceneLoadingView {
  const overlay = document.createElement('div')
  overlay.setAttribute('role', 'status')
  overlay.dataset.sceneLoading='true'
  overlay.style.cssText = 'position:fixed;inset:0;z-index:1000;display:grid;place-content:center;gap:16px;padding:24px;text-align:center;background:#0a0f0fee;color:#eee;font:16px system-ui'
  document.body.append(overlay)
  return {
    loading() { overlay.replaceChildren(document.createTextNode('Загрузка…')) },
    failed(retry,leave) {
      const message = document.createElement('div')
      message.textContent = 'Не удалось загрузить экран. Проверь соединение и повтори попытку.'
      const button = document.createElement('button')
      button.textContent = 'Повторить'
      button.style.cssText = 'padding:14px 24px;border-radius:8px;font:inherit;cursor:pointer'
      button.onclick = retry
      overlay.replaceChildren(message, button)
      if(leave){const back=document.createElement('button');back.textContent='В лобби';back.style.cssText=button.style.cssText;back.onclick=leave;overlay.append(back)}
      button.focus()
    },
    remove() { overlay.remove() },
  }
}

/** Loads scene code on first use. Leaving during import/retry never mounts it
 * into an obsolete stage. Failed network loads remain explicitly retryable. */
export class DeferredScene implements Scene {
  private scene?: Scene
  private active?: Scene
  private pending?: Promise<Scene>
  private generation = 0
  private view?: SceneLoadingView
  private resume?: () => void

  constructor(private readonly load: () => Promise<Scene>, private readonly feedback = loadingView) {}

  async mount(ctx: SceneCtx, data: unknown): Promise<void> {
    const generation = ++this.generation
    while (!this.scene && generation === this.generation) {
      const view = this.view ??= this.feedback()
      view.loading()
      try {
        const pending = this.pending ??= this.load()
        this.scene = await pending
      } catch {
        this.pending = undefined
        if (generation !== this.generation) return
        await new Promise<void>(resolve => {
          this.resume = resolve
          view.failed(() => { this.resume = undefined; resolve() },()=>void ctx.manager.goTo('lobby'))
        })
      }
    }
    if (generation !== this.generation || !this.scene) return
    this.view?.remove()
    this.view = undefined
    this.active = this.scene
    await this.active.mount(ctx, data)
  }

  unmount(): void {
    this.generation++
    this.resume?.()
    this.resume = undefined
    this.view?.remove()
    this.view = undefined
    this.active?.unmount()
    this.active = undefined
  }

  get update(): ((dt: number) => void) | undefined {
    return this.active?.update ? dt => this.active?.update?.(dt) : undefined
  }
}
