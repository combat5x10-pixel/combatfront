import type { Container } from 'pixi.js'
import type { AppHandles } from './app'
import type { SceneManager } from './sceneManager'

/**
 * Context passed to every scene on mount.
 * `stage` is a fresh Container parented under app.stage; cleared on unmount.
 */
export interface SceneCtx {
  stage: Container
  app: AppHandles
  manager: SceneManager
}

/**
 * Scene lifecycle:
 *  - mount: called once when scene becomes active; build UI inside ctx.stage.
 *  - unmount: called once when navigating away; clean up listeners, timers, subscriptions.
 *  - update: called every frame while scene is active. dt is in seconds.
 */
export interface Scene {
  mount(ctx: SceneCtx, data: unknown): void | Promise<void>
  unmount(): void
  update?(dt: number): void
}
