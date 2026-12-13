import { Container, FederatedPointerEvent, Graphics, Text, TextStyle } from 'pixi.js'
import { t as translateText } from '../i18n'

const textSources = new WeakMap<Text, { source: string; translate: boolean }>()

/** Update the caption without losing its source when the language changes. */
export function setLocalizedText(label: Text, source: string): void {
  const entry = textSources.get(label)
  if (entry) entry.source = source
  label.text = entry?.translate === false ? source : translateText(source)
}

export interface TextOpts {
  text: string
  x: number
  y: number
  size?: number
  color?: number
  family?: string
  align?: 'center' | 'left' | 'right'
  /** Player names and room codes are preserved verbatim. */
  translate?: boolean
}

/** Creates a Pixi Text anchored at (anchorX, 0.5) by default — pos (x, y) is the text center. */
export function makeText(opts: TextOpts): Text {
  const align = opts.align ?? 'center'
  const t = new Text({
    text: opts.translate === false ? opts.text : translateText(opts.text),
    style: new TextStyle({
      fontFamily: opts.family ?? 'sans-serif',
      fontSize: opts.size ?? 22,
      fill: opts.color ?? 0xffffff,
      align,
    }),
  })
  t.anchor.set(align === 'center' ? 0.5 : align === 'right' ? 1 : 0, 0.5)
  t.position.set(opts.x, opts.y)
  const entry = { source: opts.text, translate: opts.translate !== false }
  textSources.set(t, entry)
  if (entry.translate && typeof window !== 'undefined') {
    const refresh = (): void => { t.text = translateText(entry.source) }
    window.addEventListener('combat:locale-changed', refresh)
    t.once('destroyed', () => window.removeEventListener('combat:locale-changed', refresh))
  }
  return t
}

export interface ButtonOpts {
  text: string
  x: number
  y: number
  width: number
  height: number
  bg: number
  fg: number
  fontSize?: number
  onTap: () => void
}

/**
 * A clickable rectangular button: bg rectangle + centered label.
 * Returns a Container with helpers attached for in-place updates.
 */
export interface Button extends Container {
  setLabel(text: string, fg?: number, fontSize?: number, translate?: boolean): void
  setBg(bg: number): void
}

export function makeButton(opts: ButtonOpts): Button {
  const c = new Container() as Button
  c.position.set(opts.x, opts.y)

  let bgColor = opts.bg
  const bg = new Graphics()
  drawBg(bg, opts.width, opts.height, bgColor)
  c.addChild(bg)

  let label = makeText({
    text: opts.text,
    x: 0,
    y: 0,
    size: opts.fontSize ?? 22,
    color: opts.fg,
  })
  c.addChild(label)

  c.eventMode = 'static'
  c.cursor = 'pointer'
  // hitArea via the bg graphic is automatic in Pixi v8 since Graphics has bounds
  c.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation()
    opts.onTap()
  })

  c.setLabel = (text: string, fg?: number, fontSize?: number, translate = true) => {
    c.removeChild(label)
    label.destroy()
    label = makeText({
      text,
      x: 0,
      y: 0,
      size: fontSize ?? opts.fontSize ?? 22,
      color: fg ?? opts.fg,
      translate,
    })
    c.addChild(label)
  }

  c.setBg = (newBg: number) => {
    bgColor = newBg
    bg.clear()
    drawBg(bg, opts.width, opts.height, bgColor)
  }

  return c
}

function drawBg(g: Graphics, w: number, h: number, color: number): void {
  // Bg rect is drawn around (0, 0) so the container's position is the button center.
  g.rect(-w / 2, -h / 2, w, h).fill(color)
}
