import { canonicalText, t } from './index'
import { translateGeneratedText } from './messages'

// These nodes contain original player text or recorded conversations. Changing
// the interface language must never rewrite a name, draft, quote or history.
const TEXT_EXCLUSIONS = [
  'script', 'style', 'noscript', 'textarea',
  '[contenteditable]:not([contenteditable="false"])',
  '[translate="no"]', '[data-no-translate]', '[data-i18n-ignore]',
  '.profile-name', '.registry-avatar', '#registry-sheet-title',
  '.room-list-nick',
  '.br-ms-quote > b', '.br-ms-quote > span', '.br-ms-reply-preview > div',
].join(',')
// Only explicit system/template bodies may be translated inside conversations.
const MESSAGE_BODIES = '.br-ms-message > div,.ic-message > p:not(.ic-battle-caption),[data-stream]'
const ATTRIBUTE_EXCLUSIONS = 'script,style,noscript,[translate="no"],[data-i18n-ignore],[contenteditable]:not([contenteditable="false"])'
const LABEL_ATTRIBUTES = ['placeholder', 'title', 'aria-label', 'alt'] as const
const OBSERVED_ATTRIBUTES = [...LABEL_ATTRIBUTES, 'value', 'translate', 'data-no-translate', 'data-i18n-ignore', 'data-i18n-system', 'data-i18n-report', 'contenteditable']
interface Translation { source: string; rendered: string }

/** Retain the canonical source, but accept later writes made by the UI. */
function nextTranslation(value: string, previous: Translation | undefined, translate: (source: string) => string): Translation {
  const source = previous && value === previous.rendered ? previous.source : canonicalText(value)
  return { source, rendered: translate(source) }
}

/** A bounded presentation adapter: no HTML replacement or application-state writes. */
export function createDomLocalizer(translate: (source: string) => string = t): { localize(root: Node): void } {
  const texts = new WeakMap<Node, Translation>()
  const attributes = new WeakMap<Element, Map<string, Translation>>()

  function localizeText(node: Node): void {
    const value = node.nodeValue ?? ''
    const previous = texts.get(node)
    if (!value.trim() || !previous && !/\p{L}/u.test(value)) return
    const parent = node.parentElement
    if (!parent || parent.closest(TEXT_EXCLUSIONS)) return
    const message = parent.closest(MESSAGE_BODIES)
    if (message && message.getAttribute('data-i18n-system') === null) return
    const next = nextTranslation(value, previous, parent.closest('[data-i18n-system]') ? source => translateGeneratedText(source, translate,!!parent.closest('[data-i18n-report]')) : translate)
    texts.set(node, next)
    if (value !== next.rendered) node.nodeValue = next.rendered
  }

  function localizeAttributes(element: Element): void {
    if (element.closest(ATTRIBUTE_EXCLUSIONS)) return
    let saved = attributes.get(element)
    if (!saved) { saved = new Map(); attributes.set(element, saved) }
    for (const name of LABEL_ATTRIBUTES) {
      const value = element.getAttribute(name)
      if (value === null) { saved.delete(name); continue }
      const next = nextTranslation(value, saved.get(name), translate)
      saved.set(name, next)
      if (value !== next.rendered) element.setAttribute(name, next.rendered)
    }
    // Input/textarea contents belong to the player. Only actual button captions
    // use `value` as visible interface text.
    if (element.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(element.getAttribute('type') ?? '')) {
      const input = element as HTMLInputElement
      const next = nextTranslation(input.value, saved.get('value'), translate)
      saved.set('value', next)
      if (input.value !== next.rendered) input.value = next.rendered
    }
  }

  return {
    localize(root: Node): void {
      const pending = [root]
      while (pending.length) {
        const node = pending.pop()!
        if (node.nodeType === 3) { localizeText(node); continue }
        if (node.nodeType === 1) {
          const element = node as Element
          localizeAttributes(element)
          // Excluded text subtrees may still contain accessible controls, such
          // as a translated close label beside an unchanged player quotation.
          if (element.matches('script,style,noscript,textarea,[translate="no"],[data-i18n-ignore]')) continue
        }
        for (const child of Array.from(node.childNodes)) pending.push(child)
      }
    },
  }
}

/** Observe only changed nodes; the complete tree is visited once per language switch. */
export function installDomLocalization(root: HTMLElement = document.documentElement): () => void {
  const localizer = createDomLocalizer()
  const queued = new Set<Node>()
  let scheduled = false
  let stopped = false
  const flush = (): void => {
    scheduled = false
    if (stopped) return
    const nodes = new Set(queued)
    queued.clear()
    for (const node of nodes) {
      if (!node.isConnected) continue
      // A newly inserted parent already includes any separately queued child.
      let covered = false
      for (let parent = node.parentNode; parent; parent = parent.parentNode) {
        if (nodes.has(parent)) { covered = true; break }
      }
      if (covered) continue
      localizer.localize(node)
    }
  }
  const enqueue = (node: Node): void => {
    queued.add(node)
    if (!scheduled) { scheduled = true; queueMicrotask(flush) }
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') for (const node of Array.from(record.addedNodes)) enqueue(node)
      else enqueue(record.target)
    }
  })
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: OBSERVED_ATTRIBUTES })
  const refresh = (): void => localizer.localize(root)
  window.addEventListener('combat:locale-changed', refresh)
  refresh()
  return () => {
    stopped = true
    observer.disconnect()
    queued.clear()
    window.removeEventListener('combat:locale-changed', refresh)
  }
}
