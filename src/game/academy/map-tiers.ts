import {ACADEMY_MAP_TIERS} from '../../core/maps/catalog'
import type {MapId} from '../../core/maps/types'

/** Three disjoint map sets. Search sees training freely; the admission
 * decision sees validation; the closed holdout is read only by promotion. */
export const TRAINING_MAPS:readonly MapId[]=['flat-v1','mining-v1',...ACADEMY_MAP_TIERS.filter(m=>m.tier==='training').map(m=>m.id)]
export const VALIDATION_MAPS:readonly MapId[]=['highlands-v1','valley-v1']
export const HOLDOUT_MAPS:readonly MapId[]=ACADEMY_MAP_TIERS.filter(m=>m.tier==='holdout').map(m=>m.id)
/** Terrain-and-route drills keep relief-rich training maps of the same tier. */
export const TERRAIN_TRAINING_MAPS:readonly MapId[]=['mining-v1','academy-ridges-v1']
export type MapTier='training'|'validation'|'holdout'
export function mapTier(id:MapId):MapTier|undefined{return TRAINING_MAPS.includes(id)||TERRAIN_TRAINING_MAPS.includes(id)?'training':VALIDATION_MAPS.includes(id)?'validation':HOLDOUT_MAPS.includes(id)?'holdout':undefined}
/** Holdout runs on a version promotion or once per this many accepted lessons. */
export const HOLDOUT_EVERY_LESSONS=5
