import {CATALOG} from './workshopCatalog'
import {validTileEdits,validTileOverrides,type TileOverrides} from './workshopParameterSchema'
export const WORKSHOP_COLS = 10
export const WORKSHOP_ROWS = 20
const count = WORKSHOP_COLS * WORKSHOP_ROWS

export interface EditorTile { feature?: string; infrastructure?: string; settlement?: string; overrides?: TileOverrides }
/** Only author choices are persisted. Derived elevations, layers and game effects are rebuilt from this versioned recipe. */
export interface EditorMap { schema: 1; seed: number; baseId: string; cells: EditorTile[]; projection?: 'orthographic' }

const ids = (items: { id: string }[]) => new Set(items.map(entry => entry.id))
export const bases = ids(CATALOG.bases)
export const features = ids(CATALOG.features)
export const infrastructure = ids(CATALOG.infrastructure)
export const settlements = ids(CATALOG.settlements)
export function isEditorMap(input: unknown): input is EditorMap {
  if (!input || typeof input !== 'object') return false
  const map = input as Partial<EditorMap>
  if (map.projection !== undefined && map.projection !== 'orthographic') return false
  if (map.schema !== 1 || !Number.isInteger(map.seed) || map.seed! < 0 || map.seed! > 0xffffffff
    || !bases.has(map.baseId ?? '') || !Array.isArray(map.cells) || map.cells.length !== count) return false
  for (const tile of map.cells) {
    if (!tile || typeof tile !== 'object' || Array.isArray(tile)) return false
    if (Object.keys(tile).some(key => !['feature', 'infrastructure', 'settlement', 'overrides'].includes(key))) return false
    if (tile.overrides !== undefined && !validTileOverrides(tile.overrides)) return false
    if (tile.feature !== undefined && !features.has(tile.feature)) return false
    if (tile.infrastructure !== undefined && !infrastructure.has(tile.infrastructure)) return false
    if (tile.settlement !== undefined && !settlements.has(tile.settlement)) return false
  }
  return true
}


/** Historical v168 rooms carry authored cells and subsequent gameplay edits
 * separately. All room photographs remain available under their immutable IDs. */
export type WorkshopRoomRecipe = EditorMap & { projectArtEdits?: Record<string,TileOverrides> }

export function isWorkshopRoomRecipe(value:unknown):value is WorkshopRoomRecipe {
  if(!isEditorMap(value))return false
  const recipe=value as WorkshopRoomRecipe
  return Object.keys(recipe).every(key=>['schema','seed','baseId','cells','projection','projectArtEdits'].includes(key)) &&
    (recipe.projectArtEdits===undefined || recipe.projection==='orthographic' && validTileEdits(recipe.projectArtEdits))
}

/** Physical fields used by the editor's terrain plate and its generation cache. */
export function artworkOverrides(tile: EditorTile) {
  const v=tile.overrides, layers=v?.layers
  return [v?.elevationM,v?.relief,layers?.water,layers?.surface,layers?.vegetation,layers?.structures,layers?.road,layers?.passable,v?.label]
}
