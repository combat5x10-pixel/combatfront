import { COMBAT_VIEW, fitCombatViewport } from '../../engine/viewport'

export const BRIGADE_PANEL_WIDTH = 56
export const BRIGADE_ARROW_WIDTH = 40
export interface BrigadeSafeArea { top: number; right: number; bottom: number; left: number }

/** Fit the two footer rows into the existing 58px footer and lower letterbox. */
export function brigadeFrontBars(gap:number,safeTop=0) {
  const available=58+Math.max(0,gap)
  const modeHeight=Math.min(44,Math.floor(available/2))
  const percentHeight=Math.min(46,available-modeHeight)
  const summaryHeight=Math.max(23,Math.min(44,gap-safeTop))
  return {modeHeight,percentHeight,summaryHeight}
}

/** Reference layout: 26px circles, 36px rows, first centre level with the field.
 * A short screen scrolls the stack above the arrow; it never shrinks the map. */
export function brigadeDistrictSignalStack(fieldHeight: number, gutterWidth: number, count: number) {
  const size = 26, step = 36, top = -step / 2
  const height = Math.max(0, Math.min(count * step, fieldHeight / 2 - 46 - 4 - top))
  return { size, step, top, height, visible: gutterWidth >= size && count > 0 && height >= step }
}

/** Preserve the v82 field fit exactly. Controls use the black gutters that fit
 * already leaves; their dimensions never change the field or its safe area. */
export function brigadeDistrictLayout(width: number, height: number, safe: BrigadeSafeArea,
  commander = true, offset = { left: 0, top: 0 }) {
  const fit = fitCombatViewport(width, height, safe)
  const left = fit.left + offset.left, top = fit.top + offset.top
  const fieldTop = top + COMBAT_VIEW.topHeight * fit.scale, fieldHeight = COMBAT_VIEW.fieldHeight * fit.scale
  const navWidth = Math.max(12, Math.min(BRIGADE_ARROW_WIDTH, (width - fit.width - safe.left - safe.right) / 2))
  const fieldRight = left + fit.width
  const rightGutter = Math.max(0, offset.left + width - safe.right - fieldRight)
  const panelWidth = commander ? Math.min(BRIGADE_PANEL_WIDTH, rightGutter) : 0
  return { ...fit, left, top, fieldTop, fieldHeight, headerHeight: COMBAT_VIEW.topHeight * fit.scale,
    nav: { left: offset.left + safe.left, right: offset.left + width - safe.right - navWidth,
      width: navWidth, centerY: fieldTop + fieldHeight / 2 },
    panel: { left: fieldRight + (rightGutter - panelWidth) / 2, top: fieldTop,
      width: panelWidth, height: fieldHeight },
  }
}
