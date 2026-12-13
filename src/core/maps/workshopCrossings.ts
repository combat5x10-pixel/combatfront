import {tileInfo, WORKSHOP_COLS as COLS, WORKSHOP_ROWS as ROWS, type EditorMap} from './mapWorkshop'
import {itemById} from './workshopCatalog'

type Cell = ReturnType<typeof tileInfo>
type Axis = readonly [number, number]
const axes: readonly Axis[] = [[1,0], [0,1], [1,1], [1,-1]]

function offset(index: number, dx: number, dy: number) {
  const x = index % COLS + dx, y = Math.floor(index / COLS) + dy
  return x >= 0 && x < COLS && y >= 0 && y < ROWS ? y * COLS + x : -1
}

/** Direction of the deck between the nearest banks/road approaches. */
export function crossingAxis(tiles: Cell[], index: number): Axis {
  let best = axes[0], bestScore = -Infinity
  for (const axis of axes) {
    const [dx,dy] = axis
    let score = dx && dy ? -.5 : 0
    for (const sign of [-1,1]) {
      for (let distance = 1; distance <= 3; distance++) {
        const next = offset(index, dx * sign * distance, dy * sign * distance)
        if (next < 0) break
        const {cell,infrastructure} = tiles[next]
        if (cell.layers.water === 'river' || cell.layers.water === 'pond' || cell.visual?.relief === 'gully') continue
        const approach = infrastructure && itemById.get(infrastructure)
        score += (approach && (approach.linear || approach.id === 'station') ? 5 : 2) / distance
        break
      }
    }
    if (score > bestScore) { best = axis; bestScore = score }
  }
  return best
}

/** Adjacent samples along one deck across a wide channel form one crossing.
 * Adjacent parallel crossings along the bank still count separately. */
export function workshopCrossings(map: EditorMap): {kind:string;cells:number[]}[] {
  const tiles = map.cells.map((_,i) => tileInfo(map,i))
  const decks = tiles.map((tile,i) => tile.infrastructure && itemById.get(tile.infrastructure)?.visual === 'bridge' ? crossingAxis(tiles,i) : undefined)
  const seen = new Set<number>()
  const crossings: {kind:string;cells:number[]}[] = []
  decks.forEach((axis,i)=>{
    if (!axis || seen.has(i)) return
    const kind = tiles[i].infrastructure!
    const cells = [i]
    seen.add(i)
    for (const sign of [-1,1]) {
      let next = offset(i,sign*axis[0],sign*axis[1])
      while (next >= 0 && !seen.has(next) && decks[next]===axis && tiles[next].infrastructure===kind) {
        cells.push(next)
        seen.add(next)
        next = offset(next,sign*axis[0],sign*axis[1])
      }
    }
    crossings.push({kind,cells:cells.sort((a,b)=>a-b)})
  })
  return crossings
}
