import test from 'node:test'
import assert from 'node:assert/strict'
import { DeferredScene, type SceneLoadingView } from '../src/engine/deferredScene'
import type { Scene, SceneCtx } from '../src/engine/scene'
const ctx = {} as SceneCtx
function fixture() {
  const calls: unknown[] = []
  const scene: Scene = {mount: (_ctx, data) => { calls.push(data) }, unmount: () => { calls.push('unmount') }, update: dt => {calls.push(dt)}}
  let retry = () => {}
  const view: SceneLoadingView = {loading: () => {calls.push('loading')}, failed: fn => {calls.push('failed');retry=fn}, remove: () => {calls.push('remove')}}
  return {calls,scene,view,retry:()=>retry()}
}
test('scene code is deferred, cached, and receives each navigation payload', async () => {
  const f=fixture(); let imports=0
  const scene=new DeferredScene(async()=>{imports++;return f.scene},()=>f.view)
  assert.equal(imports,0)
  await scene.mount(ctx,{match:'one'}); scene.update?.(.05); scene.unmount()
  await scene.mount(ctx,{match:'two'}); scene.unmount()
  assert.equal(imports,1)
  assert.deepEqual(f.calls,['loading','remove',{match:'one'},.05,'unmount',{match:'two'},'unmount'])
})
test('leaving before import completion never mounts an obsolete scene',async()=>{
  const f=fixture();let resolve!:(scene:Scene)=>void
  const scene=new DeferredScene(()=>new Promise(done=>{resolve=done}),()=>f.view)
  const mounting=scene.mount(ctx,'obsolete');scene.unmount();resolve(f.scene);await mounting
  assert.deepEqual(f.calls,['loading','remove']);assert.equal(scene.update,undefined)
  await scene.mount(ctx,'current');assert.equal(f.calls.at(-1),'current')
})
test('failed chunk load is retryable without losing navigation data',async()=>{
  const f=fixture();let attempts=0
  const scene=new DeferredScene(async()=>{if(++attempts===1)throw Error('offline');return f.scene},()=>f.view)
  const mounting=scene.mount(ctx,'saved-battle');await Promise.resolve();await Promise.resolve()
  assert.equal(f.calls.at(-1),'failed');f.retry();await mounting
  assert.equal(attempts,2);assert.equal(f.calls.at(-1),'saved-battle')
})
test('leaving retry screen settles pending navigation and removes the overlay',async()=>{
  const f=fixture();const scene=new DeferredScene(async()=>{throw Error('offline')},()=>f.view)
  const mounting=scene.mount(ctx,'obsolete');await Promise.resolve();await Promise.resolve();scene.unmount();await mounting
  assert.equal(f.calls.at(-1),'remove');assert.equal(scene.update,undefined)
})
test('DOM-only scenes do not start an idle animation loop',async()=>{
  const f=fixture();delete f.scene.update;const scene=new DeferredScene(async()=>f.scene,()=>f.view)
  await scene.mount(ctx,null);assert.equal(scene.update,undefined)
})
