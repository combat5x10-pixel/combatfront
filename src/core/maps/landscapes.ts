import ravinesUrl from '../../assets/combat/expressive-v1/ravines-v1.webp'
import miningUrl from '../../assets/combat/expressive-v1/mining-v1.webp'
import floodplainUrl from '../../assets/combat/expressive-v1/floodplain-v1.webp'
import data from './landscape-data.json'
import type {MapDefinition} from './types'

// Precomputed from scripts/landscape-source.ts; no geometry sampling on phones.
const textures = {'ravines-v1':ravinesUrl,'mining-v1':miningUrl,'floodplain-v1':floodplainUrl}
export const NEW_LANDSCAPES: readonly MapDefinition[] = data.map(map => ({
  ...map, backgroundUrl:textures[map.id as keyof typeof textures],
})) as MapDefinition[]
