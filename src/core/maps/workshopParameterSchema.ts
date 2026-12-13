import type { MapCell, ReliefKind, TerrainKnowledge, TerrainLayers } from './types'
export interface TileParameters {
  label: string
  elevationM: number
  relief: ReliefKind
  layers: TerrainLayers
  effects: NonNullable<MapCell['effects']>
  composition: NonNullable<MapCell['composition']>
  knowledge: TerrainKnowledge
}
type Overrides<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] }
export type TileOverrides = Overrides<TileParameters>

export const TILE_PARAMETER_LIMITS = {
  elevationM: [-12000, 12000], movement: [.01, 1.25], directDamage: [0, 1], artilleryDamage: [0, 1],
  construction: [.01, 10], obstructionM: [0, 1000], composition: [0, 1],
} as const
const stage = ['briefing','observed','entered','debrief']
const layerOptions = {
  surface:['firm','soft','waterlogged','rough'], vegetation:['none','sparse','forest'],
  structures:['none','ruins','buildings','industrial'], road:['none','road'], water:['none','wetland','river','pond'],
  passable:[true,false], cover:['none','light','strong'], concealment:['none','light','strong'],
  observation:['restricted','normal','extended'], communications:['restricted','normal','advantaged'],
} satisfies Record<keyof TerrainLayers, readonly unknown[]>
const intelFields = new Set(['elevation','surface','vegetation','structures','water','road','passability',
  'cover','concealment','movement','observation','communications'] satisfies (keyof TerrainKnowledge)[])
const compositionFields = new Set(['forest','buildings','wet','rough','road'])
const effectFields = new Set(['movement','directDamage','artilleryDamage','obstructionM','construction'])
const reliefOptions = new Set(['plain','slope','ridge','gully','spoil-tip','pit','floodplain','water','undetermined'])
const inRange = (v:unknown, [min,max]:readonly [number,number]) => typeof v==='number' && Number.isFinite(v) && v>=min && v<=max

function everyField(value:unknown, valid:(k:string,v:unknown)=>boolean):boolean {
  return !!value && typeof value==='object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value)===Object.prototype || Object.getPrototypeOf(value)===null) &&
    Object.entries(value).every(([k,v])=>valid(k,v))
}

export function validTileOverrides(value:unknown): value is TileOverrides {
  return everyField(value,(key,v)=>{
    switch(key) {
      case 'label': return typeof v==='string' && !!v.trim() && v.length<=100
      case 'relief': return typeof v==='string' && reliefOptions.has(v)
      case 'elevationM': return inRange(v,TILE_PARAMETER_LIMITS.elevationM)
      case 'layers': return everyField(v,(k,x)=>Object.hasOwn(layerOptions,k) &&
        (layerOptions[k as keyof TerrainLayers] as readonly unknown[]).includes(x))
      case 'knowledge': return everyField(v,(k,x)=>intelFields.has(k as keyof TerrainKnowledge) && typeof x==='string' && stage.includes(x))
      case 'composition': return everyField(v,(k,x)=>compositionFields.has(k) && inRange(x,TILE_PARAMETER_LIMITS.composition))
      case 'effects': return everyField(v,(k,x)=>effectFields.has(k) && inRange(x,TILE_PARAMETER_LIMITS[k as keyof TileParameters['effects']]))
      default: return false
    }
  })
}


export function validTileEdits(value:unknown):value is Record<string,TileOverrides> {
  return everyField(value,(key,settings)=>{
    const index=Number(key)
    return String(index)===key && Number.isInteger(index) && index>=0 && index<200 && validTileOverrides(settings)
  })
}
