/** One opt-in, tab-local sample. The game calls the optional hook only after
 * finishing its regular frame, never from input-triggered or resize redraws. */
export interface Distribution { count:number; p50:number; p95:number }
export interface BattlePerformanceResult {
  at:string; mode:string; device:string; browser:string; viewport:string; build:string
  durationMs:number; frames:Distribution; inputs:Distribution|null
}
interface History { result?:BattlePerformanceResult; message:string }
type Frame = (mode:string, canvas:HTMLCanvasElement, scene:AbortSignal) => void
const STORAGE_KEY = 'combat:device-performance:v1'
const DURATION_MS = 30_000
let memory:History|undefined
let phase:'off'|'armed'|'running' = 'off'
export let recordBattleFrame:Frame|undefined
export let interruptBattleMeasurement:((reason:string)=>void)|undefined

function distribution(values:number[]):Distribution|null {
  if (!values.length) return null
  const sorted = values.sort((a,b) => a-b)
  const percentile = (fraction:number) => Math.round(sorted[Math.ceil(sorted.length*fraction)-1]*10)/10
  return {count:sorted.length,p50:percentile(.5),p95:percentile(.95)}
}
function history():History {
  if (memory) return memory
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (parsed && typeof parsed.message === 'string') memory = parsed
  } catch { /* Storage may be unavailable for this origin. */ }
  return memory ?? {message:''}
}
function save(value:History):void {
  memory = value
  try { localStorage.setItem(STORAGE_KEY,JSON.stringify(value)) }
  catch { memory = {...value,message:`${value.message} Доступно только в этой вкладке.`} }
}
export function performanceStatus() { return {...history(),phase} }
export function cancelBattleMeasurement():void {
  if (interruptBattleMeasurement) interruptBattleMeasurement('Замер отменён.')
  else if (phase === 'armed') {
    phase = 'off'
    recordBattleFrame = undefined
    save({...history(),message:'Замер отменён.'})
  }
}
export function armBattleMeasurement(label:string):void {
  cancelBattleMeasurement()
  phase = 'armed'
  recordBattleFrame = (mode,canvas,scene) => {
    if (scene.aborted || document.hidden) return
    phase = 'running'
    const listeners = new AbortController()
    const signal = listeners.signal
    const started = performance.now()
    let previous = started
    const frames:number[] = []
    const inputLatency:number[] = []
    const pending:number[] = []
    const viewport = `${window.innerWidth} × ${window.innerHeight} CSS px, DPR ${window.devicePixelRatio}, поле ${canvas.width} × ${canvas.height} px`
    const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src.split('/').at(-1)?.split('?')[0]
    const info = typeof __BUILD_INFO__ === 'undefined' ? 'разработка' : `${__BUILD_INFO__.version} · ${__BUILD_INFO__.date} · ${__BUILD_INFO__.hash}`
    const build = script ? `${info} · ${script}` : info
    const stop = () => {
      phase = 'off'
      recordBattleFrame = undefined
      interruptBattleMeasurement = undefined
      listeners.abort()
    }
    const interrupt = (reason:string) => {
      stop()
      save({...history(),message:reason+' Для нового замера нажмите кнопку ещё раз.'})
    }
    interruptBattleMeasurement = interrupt
    canvas.addEventListener('pointerdown', () => { pending.push(performance.now()) },{signal,capture:true,passive:true})
    document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt('Замер прерван при сворачивании игры.') },{signal})
    window.addEventListener('pagehide', () => interrupt('Замер прерван при выходе из игры.'),{signal})
    window.addEventListener('resize', () => interrupt('Замер прерван при изменении размера экрана.'),{signal})
    scene.addEventListener('abort', () => interrupt('Вы покинули бой до завершения замера.'),{signal,once:true})
    recordBattleFrame = (nextMode,nextCanvas) => {
      if (mode !== nextMode || canvas !== nextCanvas) { interrupt('Изменился режим или поле боя.'); return }
      const now = performance.now()
      frames.push(now-previous)
      previous = now
      for (const arrival of pending) inputLatency.push(now-arrival)
      pending.length = 0
      if (now-started < DURATION_MS) return
      stop()
      save({message:'Замер завершён.',result:{at:new Date().toISOString(),mode,device:label.trim().slice(0,80),
        browser:navigator.userAgent,viewport,build,durationMs:Math.round(now-started),
        frames:distribution(frames)!,inputs:distribution(inputLatency)}})
    }
  }
}
