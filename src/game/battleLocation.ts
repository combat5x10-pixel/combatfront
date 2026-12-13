import type { GridCell, Side } from '@core/types'

export function gridReference(cell: GridCell): string {
  return `${String.fromCharCode(65 + cell.col)}${cell.row + 1}`
}

/** Left/right follow the displayed field; red rotates rows, not columns. */
export function battleLocation(cell: GridCell, side: Side): string {
  const lane = cell.col <= 2 ? 'левый фланг' : cell.col >= 7 ? 'правый фланг' : 'центр'
  const depth = side === 'blue' ? cell.row : 19 - cell.row
  const area = depth >= 15 ? 'у ваших баз' : depth >= 11 ? 'ваша половина поля'
    : depth >= 8 ? 'середина поля' : depth >= 5 ? 'половина противника' : 'у баз противника'
  return `${lane}, ${area}`
}
