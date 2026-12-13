import test from 'node:test'
import assert from 'node:assert/strict'
import { createDomLocalizer } from '../src/i18n/dom'

// A minimal DOM surface tests the production adapter without installing another
// browser implementation. Layout and actual MutationObserver delivery are browser QA.
class ElementStub {
  readonly nodeType = 1
  parentElement: ElementStub | null = null
  parentNode: ElementStub | null = null
  childNodes: Array<ElementStub | TextStub> = []
  attributes = new Map<string, string>()
  value = ''
  constructor(readonly tagName: string, attrs: Record<string, string> = {}) {
    this.attributes = new Map(Object.entries(attrs))
  }
  append(node: ElementStub | TextStub): void { node.parentElement = node.parentNode = this; this.childNodes.push(node) }
  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null }
  setAttribute(name: string, value: string): void { this.attributes.set(name, value) }
  matches(selectors: string): boolean {
    return selectors.split(',').some(selector => {
      selector = selector.trim()
      const child = selector.match(/^(.*?)\s*>\s*(.*?)$/)
      if (child) return this.matches(child[2]) && !!this.parentElement?.matches(child[1])
      const not = selector.match(/^(.*?):not\((.*?)\)$/)
      if (not) return this.matches(not[1]) && !this.matches(not[2])
      if (selector.startsWith('.')) return (this.getAttribute('class') ?? '').split(/\s+/).includes(selector.slice(1))
      if (/^[a-z]+$/i.test(selector)) return this.tagName.toLowerCase() === selector.toLowerCase()
      const attribute = selector.match(/^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/)
      return !!attribute && this.attributes.has(attribute[1]) && (attribute[2] === undefined || this.getAttribute(attribute[1]) === attribute[2])
    })
  }
  closest(selectors: string): ElementStub | null { return this.matches(selectors) ? this : this.parentElement?.closest(selectors) ?? null }
}
class TextStub {
  readonly nodeType = 3
  parentElement: ElementStub | null = null
  parentNode: ElementStub | null = null
  childNodes: never[] = []
  constructor(public nodeValue: string) {}
}
const text = (value: string, parent: ElementStub): TextStub => { const node = new TextStub(value); parent.append(node); return node }
const visit = (localizer: ReturnType<typeof createDomLocalizer>, root: ElementStub): void => localizer.localize(root as unknown as Node)

test('DOM localization preserves canonical text across languages and accepts subsequent UI updates', () => {
  let locale = 'en'
  const dictionary: Record<string, Record<string, string>> = { en: { 'Лобби': 'Lobby', 'Бои': 'Battles' }, uk: { 'Лобби': 'Лобі', 'Бои': 'Бої' } }
  const localizer = createDomLocalizer(source => dictionary[locale]?.[source] ?? source)
  const root = new ElementStub('DIV'), label = text('Лобби', root)
  visit(localizer, root); assert.equal(label.nodeValue, 'Lobby')
  // Reprocessing an observer event caused by our own write is a no-op.
  visit(localizer, root); assert.equal(label.nodeValue, 'Lobby')
  locale = 'uk'; visit(localizer, root); assert.equal(label.nodeValue, 'Лобі')
  locale = 'ru'; visit(localizer, root); assert.equal(label.nodeValue, 'Лобби')
  label.nodeValue = 'Бои'; locale = 'en'; visit(localizer, root); assert.equal(label.nodeValue, 'Battles')
  locale = 'ru'; visit(localizer, root); assert.equal(label.nodeValue, 'Бои')
})

test('names, original conversations and drafts are preserved while control accessibility labels translate', () => {
  const localizer = createDomLocalizer(source => source === 'Лобби' ? 'Lobby' : source === 'Закрыть' ? 'Close' : source)
  const root = new ElementStub('DIV')
  const name = new ElementStub('BUTTON', { 'data-no-translate': '', 'aria-label': 'Закрыть' }); root.append(name)
  const nameText = text('Лобби', name)
  const history = new ElementStub('P', { translate: 'no' }); root.append(history); const original = text('Лобби', history)
  const draft = new ElementStub('TEXTAREA', { placeholder: 'Лобби' }); root.append(draft); draft.value = 'Лобби'; const draftText = text('Лобби', draft)
  const input = new ElementStub('INPUT', { type: 'text', placeholder: 'Лобби' }); root.append(input); input.value = 'Лобби'
  const submit = new ElementStub('INPUT', { type: 'submit' }); root.append(submit); submit.value = 'Закрыть'
  visit(localizer, root)
  assert.equal(nameText.nodeValue, 'Лобби'); assert.equal(name.getAttribute('aria-label'), 'Close')
  assert.equal(original.nodeValue, 'Лобби'); assert.equal(draftText.nodeValue, 'Лобби'); assert.equal(draft.value, 'Лобби')
  assert.equal(input.value, 'Лобби'); assert.equal(input.getAttribute('placeholder'), 'Lobby'); assert.equal(draft.getAttribute('placeholder'), 'Lobby')
  assert.equal(submit.value, 'Close')
})

test('new subtrees translate independently and numeric HUD changes need no dictionary lookup', () => {
  let calls = 0
  const localizer = createDomLocalizer(source => { calls++; return source === 'Бои' ? 'Battles' : source })
  const root = new ElementStub('DIV'), score = text('193', root)
  visit(localizer, root); assert.equal(calls, 0)
  score.nodeValue = '194'; visit(localizer, root); assert.equal(calls, 0)
  const added = new ElementStub('BUTTON'), label = text('Бои', added); root.append(added)
  visit(localizer, added); assert.equal(label.nodeValue, 'Battles'); assert.equal(calls, 1)
})


test('only explicit generated message bodies translate; originals and quoted text remain intact', () => {
  let locale = 'en'
  const localizer = createDomLocalizer(source => source === 'Настройки сохранены.' ? (locale === 'en' ? 'Settings saved.' : 'Налаштування збережено.') : source)
  const root = new ElementStub('DIV')
  for (const [className, tagName] of [['ic-message', 'P'], ['br-ms-message', 'DIV']]) {
    const originalArticle = new ElementStub('ARTICLE', { class: className }); root.append(originalArticle)
    const originalBody = new ElementStub(tagName); originalArticle.append(originalBody)
    const originalText = text('Настройки сохранены.', originalBody)
    const generatedArticle = new ElementStub('ARTICLE', { class: className }); root.append(generatedArticle)
    const generatedBody = new ElementStub(tagName, { 'data-i18n-system': '' }); generatedArticle.append(generatedBody)
    const generatedText = text('Настройки сохранены.', generatedBody)
    const quote = new ElementStub('SPAN', { 'data-no-translate': '' }); generatedBody.append(quote)
    const quoteText = text('Настройки сохранены.', quote)
    locale = 'en'; visit(localizer, root)
    assert.equal(generatedText.nodeValue, 'Settings saved.')
    assert.equal(originalText.nodeValue, 'Настройки сохранены.')
    assert.equal(quoteText.nodeValue, 'Настройки сохранены.')
    locale = 'uk'; visit(localizer, root)
    assert.equal(generatedText.nodeValue, 'Налаштування збережено.')
    assert.equal(originalText.nodeValue, 'Настройки сохранены.')
    assert.equal(quoteText.nodeValue, 'Настройки сохранены.')
  }
  const stream = new ElementStub('DIV', { 'data-stream': '' }); root.append(stream)
  const streamedOriginal = text('Настройки сохранены.', stream)
  visit(localizer, root); assert.equal(streamedOriginal.nodeValue, 'Настройки сохранены.')
})


test('saved report paragraphs switch languages reversibly while names and player notes remain original', () => {
  let locale: 'ru' | 'uk' | 'en' = 'en'
  const sentences: Record<string, Record<string, string>> = {
    en: { 'Вы победили': 'You won', 'Артиллерия сохранена': 'Artillery survived' },
    uk: { 'Вы победили': 'Ви перемогли', 'Артиллерия сохранена': 'Артилерію збережено' },
  }
  const localizer = createDomLocalizer(source => sentences[locale]?.[source] ?? source)
  const root = new ElementStub('SECTION', { 'data-i18n-system': '', 'data-i18n-report': '' })
  const paragraph = new ElementStub('P'); root.append(paragraph)
  const saved = 'Вы победили. Артиллерия сохранена.'
  const report = text(saved, paragraph)
  const name = new ElementStub('SPAN', { 'data-no-translate': '' }); root.append(name)
  const playerName = text('Вы победили', name)
  const note = new ElementStub('P', { translate: 'no' }); root.append(note)
  const playerNote = text(saved, note)
  for (const [language, expected] of [
    ['en', 'You won. Artillery survived.'],
    ['uk', 'Ви перемогли. Артилерію збережено.'],
    ['ru', saved],
    ['en', 'You won. Artillery survived.'],
  ] as const) {
    locale = language; visit(localizer, root)
    assert.equal(report.nodeValue, expected)
    assert.equal(playerName.nodeValue, 'Вы победили')
    assert.equal(playerNote.nodeValue, saved)
  }
})
