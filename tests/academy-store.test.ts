import test from 'node:test'
import assert from 'node:assert/strict'
import { auth } from '../src/firebase/config'
import { loadAcademy, academyAction, cachedAcademy, battleAcademy, loadAcademyWorkStatus, loadAcademyHistory, continueAcademyWork, type AcademyResponse } from '../src/game/academy/store'
import { emptyAcademy, operationalAcademy, ACADEMY_RULES } from '../src/game/academy/domain'

const response = (): AcademyResponse => { const state = emptyAcademy(); return { state, operational: operationalAcademy(state), rulesVersion: ACADEMY_RULES } }
function fixture() {
  const previousUser = auth.currentUser, previousFetch = globalThis.fetch, descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map<string, string>(), storage: Storage = {
    get length() { return values.size }, key: index => [...values.keys()][index] ?? null,
    getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, String(value)) },
    removeItem: key => { values.delete(key) }, clear: () => values.clear(),
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  const owner = (uid: string | null) => { (auth as any).currentUser = uid ? { uid, getIdToken: async () => `test-${uid}` } : null }
  owner('first-owner')
  return { values, owner, restore() {
    (auth as any).currentUser = previousUser; globalThis.fetch = previousFetch
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage')
  } }
}

test('same-owner Academy reads and actions cache only the authenticated operational profile', async () => {
  const f = fixture(), result = response(), requests: RequestInit[] = []
  try {
    globalThis.fetch = async (_path, init) => { requests.push(init!); return Response.json(result) }
    assert.deepEqual(await loadAcademy(), result); assert.deepEqual(cachedAcademy(), result.operational)
    assert.deepEqual(await academyAction('academy', 'select', { commander: 'friendly:3' }), result)
    assert.equal(JSON.parse(requests[1].body as string).commander, 'friendly:3')
    assert.ok(JSON.parse(requests[1].body as string).requestId)
    assert.deepEqual([...f.values.keys()], ['combat-academy:first-owner'])
  } finally { f.restore() }
})

test('account switches and sign-out during Academy reads or actions reject the result without writing either cache', async () => {
  for (const request of [() => loadAcademy(), () => academyAction('academy', 'chat', { text: 'Мой урок' })]) {
    for (const next of ['second-owner', null]) {
      const f = fixture()
      try {
        f.values.set('combat-academy:first-owner', 'first existing cache'); f.values.set('combat-academy:second-owner', 'second existing cache')
        globalThis.fetch = async () => { f.owner(next); return Response.json(response()) }
        await assert.rejects(request, (error: any) => error.status === 401)
        assert.equal(f.values.get('combat-academy:first-owner'), 'first existing cache')
        assert.equal(f.values.get('combat-academy:second-owner'), 'second existing cache')
        assert.equal(f.values.has('combat-academy:local'), false)
      } finally { f.restore() }
    }
  }
})

test('battle fallback never supplies a new account profile to an old account request', async () => {
  const f = fixture(), first = response().operational, second = { ...first, selected: 'friendly:3' }
  try {
    f.values.set('combat-academy:first-owner', JSON.stringify(first)); f.values.set('combat-academy:second-owner', JSON.stringify(second))
    globalThis.fetch = async () => { throw new Error('offline') }
    assert.deepEqual(await battleAcademy(), first, 'same-owner offline fallback remains available')
    globalThis.fetch = async () => { f.owner('second-owner'); return Response.json(response()) }
    assert.equal(await battleAcademy(), undefined)
    assert.deepEqual(cachedAcademy(), second)
  } finally { f.restore() }
})

test('private archived Academy history is withheld after an account switch', async () => {
  const f = fixture()
  try {
    globalThis.fetch = async () => { f.owner('second-owner'); return Response.json({ entries: [{ id: 'first-owner-private' }], next: null }) }
    await assert.rejects(() => loadAcademyHistory('academy'), (error: any) => error.status === 401)
    assert.equal(f.values.size, 0)
  } finally { f.restore() }
})

test('blocked browser storage does not discard a valid same-owner server result', async () => {
  const f = fixture(), result = response()
  try {
    localStorage.setItem = () => { throw new Error('storage quota') }
    globalThis.fetch = async () => Response.json(result)
    assert.deepEqual(await loadAcademy(), result)
  } finally { f.restore() }
})

test('chat and visible-game continuations share one in-flight request and release it after completion',async()=>{
 const f=fixture(),result=response();let calls=0,release!:(response:Response)=>void,entered!:()=>void
 const started=new Promise<void>(resolve=>{entered=resolve})
 try{
  globalThis.fetch=async()=>{calls++;entered();return new Promise<Response>(resolve=>{release=resolve})}
  const first=continueAcademyWork(),second=continueAcademyWork()
  assert.equal(first,second)
  await started;assert.equal(calls,1)
  release(Response.json(result));assert.deepEqual(await first,result);await second
  globalThis.fetch=async()=>{calls++;return Response.json(result)}
  await continueAcademyWork();assert.equal(calls,2)
 }finally{f.restore()}
})

test('concurrent battle preparations share one compact fresh profile and a later battle reloads assignments',async()=>{
 const f=fixture(),result=response(),paths:string[]=[]
 let release!:(response:Response)=>void,entered!:()=>void
 const started=new Promise<void>(resolve=>{entered=resolve})
 try{
  globalThis.fetch=async(path)=>{paths.push(String(path));entered();return new Promise<Response>(resolve=>{release=resolve})}
  const enemy=battleAcademy(),friendly=battleAcademy()
  assert.equal(enemy,friendly)
  await started;assert.deepEqual(paths,['/api/brigade/academy?operational=1'])
  release(Response.json({operational:result.operational,rulesVersion:result.rulesVersion}))
  assert.deepEqual(await enemy,result.operational);assert.deepEqual(await friendly,result.operational)
  const updated={...result.operational,selected:'friendly:2'}
  globalThis.fetch=async(path)=>{paths.push(String(path));return Response.json({operational:updated,rulesVersion:result.rulesVersion})}
  assert.deepEqual(await battleAcademy(),updated,'the next battle cannot inherit a completed old request')
  assert.equal(paths.length,2);assert.deepEqual(cachedAcademy(),updated)
 }finally{f.restore()}
})

test('overlapping Academy observers share the read without retaining a stale completed response',async()=>{
 const f=fixture(),result=response();let calls=0,release!:(response:Response)=>void,entered!:()=>void
 const started=new Promise<void>(resolve=>{entered=resolve})
 try{
  globalThis.fetch=async()=>{calls++;entered();return new Promise<Response>(resolve=>{release=resolve})}
  const first=loadAcademy({observe:true}),second=loadAcademy({observe:true})
  assert.equal(first,second);await started;assert.equal(calls,1)
  release(Response.json(result));await Promise.all([first,second])
  globalThis.fetch=async()=>{calls++;return Response.json({...result,state:{...result.state,version:2}})}
  assert.equal((await loadAcademy({observe:true})).state.version,2);assert.equal(calls,2)
 }finally{f.restore()}
})

test('background readiness reads only its boolean and never writes an operational cache',async()=>{
 const f=fixture()
 try{
  globalThis.fetch=async path=>{assert.equal(String(path),'/api/brigade/academy?workStatus=1');return Response.json({hasWork:true})}
  assert.deepEqual(await loadAcademyWorkStatus(),{hasWork:true});assert.equal(f.values.size,0)
  globalThis.fetch=async()=>{f.owner('second-owner');return Response.json({hasWork:true})}
  await assert.rejects(loadAcademyWorkStatus(),(error:any)=>error.status===401)
 }finally{f.restore()}
})

test('institutional chat waits beyond the old twelve-second deadline and preserves the caller retry identity', async t => {
  const f = fixture(), result = response(), requests: Record<string, unknown>[] = []
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let release!: (response: Response) => void, started!: () => void, signal: AbortSignal | undefined
  const entered = new Promise<void>(resolve => { started = resolve })
  try {
    globalThis.fetch = async (_path, init) => {
      requests.push(JSON.parse(init!.body as string)); signal = init!.signal as AbortSignal
      started(); return new Promise<Response>(resolve => { release = resolve })
    }
    const request = academyAction('staff', 'chat', { text: 'Разберите бой' }, 'durable-chat-intent')
    await entered
    t.mock.timers.tick(13000)
    assert.equal(signal!.aborted, false, 'the client must allow the server ninety-second model deadline')
    release(Response.json(result)); assert.deepEqual(await request, result)
    globalThis.fetch = async (_path, init) => { requests.push(JSON.parse(init!.body as string)); return Response.json(result) }
    await academyAction('staff', 'chat', { text: 'Разберите бой' }, 'durable-chat-intent')
    assert.deepEqual(requests.map(body => body.requestId), ['durable-chat-intent', 'durable-chat-intent'])
  } finally { t.mock.timers.reset(); f.restore() }
})
