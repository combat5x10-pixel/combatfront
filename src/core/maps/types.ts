export type WorkshopMapId = `workshop-map-${string}`
export const isWorkshopMapId = (value: unknown): value is WorkshopMapId =>
  typeof value === 'string' && /^workshop-map-[a-f0-9]{64}$/.test(value)
export type AcademyMapId = 'academy-fields-v1' | 'academy-ridges-v1' | 'academy-steppe-v1' | 'academy-woodland-v1' | 'academy-uplands-v1' | 'academy-township-v1' | 'academy-marsh-v1'
export type MapId = WorkshopMapId | AcademyMapId | 'workshop-preview' | 'flat-v1' | 'valley-v1' | 'highlands-v1' | 'ravines-v1' | 'mining-v1' | 'floodplain-v1' | `brigade-${0|1|2|3|4|5|6|7|8}`

export type TerrainKind = 'open' | 'forest' | 'ruins' | 'wetland'
export type BarrierKind = 'river' | 'ravine' | 'steep-slope'
export type CrossingKind = 'bridge' | 'ford' | 'crossing'

/** Independent terrain layers used by the simulation. */
export type SurfaceKind = 'firm' | 'soft' | 'waterlogged' | 'rough'
export type VegetationKind = 'none' | 'sparse' | 'forest'
export type StructureKind = 'none' | 'ruins' | 'buildings' | 'industrial'
export type RoadKind = 'none' | 'road'
export type WaterKind = 'none' | 'wetland' | 'river' | 'pond'
export type ReliefKind = 'plain' | 'slope' | 'ridge' | 'gully' | 'spoil-tip' | 'pit' | 'floodplain' | 'water' | 'undetermined'
export interface VisualCellAudit {
  col: number
  row: number
  label: string
  relief: ReliefKind
  features: string[]
  confidence: 'high' | 'medium' | 'low'
  note?: string
}
export type IntelStage = 'briefing' | 'observed' | 'entered' | 'debrief'

export interface TerrainLayers {
  surface: SurfaceKind
  vegetation: VegetationKind
  structures: StructureKind
  road: RoadKind
  water: WaterKind
  passable: boolean
  cover: 'none' | 'light' | 'strong'
  concealment: 'none' | 'light' | 'strong'
  observation: 'restricted' | 'normal' | 'extended'
  communications: 'restricted' | 'normal' | 'advantaged'
}

export interface TerrainKnowledge {
  elevation: IntelStage
  surface: IntelStage
  vegetation: IntelStage
  structures: IntelStage
  water: IntelStage
  road: IntelStage
  passability: IntelStage
  cover: IntelStage
  concealment: IntelStage
  movement: IntelStage
  observation: IntelStage
  communications: IntelStage
}

export interface MapCell {
  /** Visible features inspected against the exact image and canonical grid. */
  visual?: VisualCellAudit
  /** Area-weighted properties for mixed landscape cells; absent on legacy maps. */
  composition?: { forest: number; buildings: number; wet: number; rough: number; road: number }
  effects?: { movement: number; directDamage: number; artilleryDamage: number; obstructionM: number; construction: number }
  label?: string
  elevationM: number
  /** Deprecated migration hints. Runtime calculations use only `layers`. */
  terrain?: TerrainKind
  road?: boolean
  schemaVersion: 2
  layers: TerrainLayers
  knowledge: TerrainKnowledge
}

export interface MapEdge {
  a: { col: number; row: number }
  b: { col: number; row: number }
  barrier: BarrierKind
  crossing: CrossingKind | null
  knowledge: IntelStage
}

export interface MapDefinition {
  retired?: boolean
  artilleryFlankCols?: readonly [number, number]
  briefing?: string
  id: MapId
  revision: number
  name: string
  shortName: string
  description: string
  backgroundUrl: string
  /** Normalized master-map crop, turned counterclockwise into the tactical view. */
  backgroundCrop?: { x: number; y: number; width: number; height: number }
  cols: number
  rows: number
  cells: readonly MapCell[]
  edges: readonly MapEdge[]
  availability: 'all' | 'training'
}
