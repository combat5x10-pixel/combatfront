import { Container, Ticker } from 'pixi.js'
import type { AppHandles } from './app'
import type { Scene, SceneCtx } from './scene'
import { setBattleActive } from '../game/backgroundWork'
import { showSceneRecovery, type SceneRecoveryView } from '../ui/sceneRecovery'

/**
 * Minimal scene registry + transition controller. Replaces Excalibur's
 * Engine.add / goToScene flow.
 *
 * - Holds at most one active scene.
 * - Owns a single Pixi ticker subscription that forwards dt to scene.update.
 * - Mounts each scene under a fresh child Container so unmount can just
 *   destroy that container without affecting siblings.
 */
export class SceneManager {
  private readonly scenes = new Map<string, Scene>()
  private current: Scene | null = null
  private currentStage: Container | null = null
  private tickerCb: ((ticker: Ticker) => void) | null = null
  private transitionVersion = 0
  private recovery?: SceneRecoveryView

  constructor(private readonly handles: AppHandles, private readonly recover=showSceneRecovery) {}

  register(name: string, scene: Scene): void {
    this.scenes.set(name, scene)
  }

  async goTo(name: string, data?: unknown): Promise<void> {
    const next = this.scenes.get(name)
    if (!next) throw new Error(`SceneManager: unknown scene "${name}"`)
    const version = ++this.transitionVersion
    this.recovery?.remove();this.recovery=undefined
    window.dispatchEvent(new CustomEvent('combat:scene-changed', { detail: { scene: null } }))
    this.handles.app.ticker.stop()
    setBattleActive(name === 'game' || name === 'brigade')

    if (this.tickerCb) {
      this.handles.app.ticker.remove(this.tickerCb)
      this.tickerCb = null
    }
    if (this.current) {
      this.current.unmount()
      this.currentStage?.destroy({ children: true })
      this.currentStage = null
      this.current = null
    }

    const stage = new Container()
    this.handles.app.stage.addChild(stage)
    this.currentStage = stage
    // Mark the scene active before awaiting mount. A nested navigation can
    // now unmount/abort it safely instead of leaving two live stages behind.
    this.current = next

    const ctx: SceneCtx = { stage, app: this.handles, manager: this }
    try {
      await next.mount(ctx, data)
    } catch (error) {
      if (version === this.transitionVersion && this.current === next) {
        try { next.unmount() } catch(cleanupError) { console.error('[navigation] Screen cleanup failed',cleanupError) }
        stage.destroy({ children: true })
        this.current = null
        this.currentStage = null
        setBattleActive(false)
        console.error('[navigation] Screen failed to open',error)
        this.recovery=this.recover(()=>{if(version===this.transitionVersion)void this.goTo(name,data)},()=>{if(version===this.transitionVersion)void this.goTo('lobby')})
      }
      return
    }
    if (version !== this.transitionVersion || this.current !== next || this.currentStage !== stage) {
      return
    }

    window.dispatchEvent(new CustomEvent('combat:scene-changed', { detail: { scene: name } }))

    if (next.update) {
      this.tickerCb = (ticker: Ticker) => {
        if (version === this.transitionVersion && this.current === next) {
          next.update!(ticker.deltaMS / 1000)
        }
      }
      this.handles.app.ticker.add(this.tickerCb)
      this.handles.app.ticker.start()
    }
  }
}
