import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { getLocale, LOCALE_CHANGED, registerLocaleCatalog, requireLocalePack, setLocale, translate } from '../src/i18n'

// Packs are fetched by file name from the generated directory; the bundled
// test resolves import.meta.url to a temporary directory.
const requested: string[] = []
const packFetch = async (input: RequestInfo | URL): Promise<Response> => {
  const name = String(input).split('/').pop()!
  requested.push(name)
  return new Response(readFileSync(`src/i18n/generated/${name}`))
}
const rows: string[][] = readdirSync('src/i18n/catalogs').filter(name => name.endsWith('.json')).flatMap(name => JSON.parse(readFileSync(`src/i18n/catalogs/${name}`, 'utf8')))
const packSize = (name: string) => readFileSync(`src/i18n/generated/${name}`).length

test('start-up locale packs stay within 200 KB and every row ships in a pack', () => {
  for (const language of ['uk', 'en']) assert.ok(packSize(`${language}-core.json`) <= 200_000, `${language}-core.json is too large`)
  const shipped = new Set<string>()
  for (const name of readdirSync('src/i18n/generated').filter(name => name.startsWith('uk-')))
    for (const [source] of JSON.parse(readFileSync(`src/i18n/generated/${name}`, 'utf8'))) shipped.add(source)
  for (const [source] of rows) assert.ok(shipped.has(source), `missing from every pack: ${source}`)
})

test('screen packs load on demand, survive a language switch and translate like one catalog', async t => {
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
  const events: unknown[] = []
  const target = new EventTarget()
  target.addEventListener(LOCALE_CHANGED, event => events.push((event as CustomEvent).detail))
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { lang: 'ru' } } })
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: packFetch })
  t.after(() => {
    for (const [name, descriptor] of [['window', windowDescriptor], ['document', documentDescriptor], ['fetch', fetchDescriptor]] as const)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete (globalThis as any)[name]
  })

  await setLocale('uk', { persist: false })
  assert.deepEqual(requested, ['uk-core.json'], 'only the start-up pack precedes the first screen')
  await requireLocalePack('brigade')
  assert.deepEqual(requested, ['uk-core.json', 'uk-brigade.json'])
  assert.deepEqual(events.at(-1), { locale: 'uk', pack: 'brigade' }, 'a pack arrival refreshes text without being a language switch')

  // Mid-scene switch: the new language loads every pack the open screens use.
  await setLocale('en', { persist: false })
  assert.equal(getLocale(), 'en')
  assert.deepEqual(requested.slice(2).sort(), ['en-brigade.json', 'en-core.json'])
  assert.deepEqual(events.at(-1), { locale: 'en' })

  for (const pack of ['battle', 'academy', 'workshop', 'campaign', 'reports'] as const) await requireLocalePack(pack)
  await setLocale('uk', { persist: false })
  for (const pack of ['battle', 'academy', 'workshop', 'campaign', 'reports'] as const) await requireLocalePack(pack)
  const samples = rows.flatMap(([source]) => [source, source.replace(/\{\d+\}/g, '7')])
  const fromPacks = { uk: samples.map(text => translate(text, 'uk')), en: samples.map(text => translate(text, 'en')) }
  for (const [language, index] of [['uk', 1], ['en', 2]] as const) {
    const full: Record<string, string> = {}
    for (const row of [...rows].sort((a, b) => a[0].localeCompare(b[0]))) full[row[0]] = row[index]
    registerLocaleCatalog(language, full)
    assert.deepEqual(samples.map(text => translate(text, language)), fromPacks[language], `${language} packs differ from the complete catalog`)
  }
})

test('start-up page texts translate from the core pack before any screen group loads', () => {
  const page = readFileSync('index.html', 'utf8')
  const core = new Set<string>(JSON.parse(readFileSync('src/i18n/generated/uk-core.json', 'utf8')).map(([source]: string[]) => source))
  const onPage = rows.map(([source]) => source).filter(source => source.length >= 12 && !/\{\d+\}/.test(source) && page.includes(source))
  assert.ok(onPage.length > 0)
  for (const source of onPage) assert.ok(core.has(source), `start-up text outside the core pack: ${source}`)
})
