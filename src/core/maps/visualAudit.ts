import auditData from './visual-audit.json'
import type { MapCell, MapDefinition, ReliefKind, VisualCellAudit } from './types'
import { auditedHydrology } from './visualHydrology'

export const VISUAL_MAP_REVISION = 5
export const RELIEF_NAMES: Record<ReliefKind, string> = {
  plain: 'Ровный участок', slope: 'Склон / уступ', ridge: 'Гребень / насыпь',
  gully: 'Балка / ложбина', 'spoil-tip': 'Террикон / породный отвал',
  pit: 'Выемка / карьер', floodplain: 'Речная пойма', water: 'Водоём / русло',
  undetermined: 'Под древесным пологом не различим',
}

const briefings: Record<string, string> = {
  'flat-v1': 'Поля чередуются с рощами, поселениями и заросшей речной ложбиной. Дороги и переправы привязаны к изображению. Название «Равнина» не означает одинаковые свойства всех квадратов. Сухие фланговые маршруты артиллерии проходят по A и H; юго-восточное русло пересекает путь к J.',
  'valley-v1': 'Западные скальные склоны и гребни спускаются к реке; на востоке чередуются поля, деревья и узкие протоки. Основной мост — в столбце F, каменистые переправы — B и I. Руины и подъезды описаны по их фактическому расположению на изображении.',
  'ravines-v1': 'Поля разделены ветвящимися балками, лесополосами и дорогами. В C3, I9 и H16–H17 видны пруды; последние два квадрата содержат части одного водоёма. Застройка сёл отделена от руин. Небольшая роща, дорога или берег учитываются как часть смешанного квадрата.',
  'mining-v1': 'Крупные терриконы — F8 и G7; рядом находятся их склоны, меньшие породные отвалы и промплощадка. Железнодорожная насыпь проходит по диагонали. Посёлки, дворы, лесополосы и балки имеют собственные свойства; застройка не считается автоматически разрушенной.',
  'floodplain-v1': 'Западная река образует излучины и старицы; у южного края русло заходит в C19–C20. Центральный лес перемежается расчистками и рединами, восточнее лежат поля и поселения. Переправ через основное русло нет. Сухой западный коридор артиллерии проходит по E, восточный — по J.',
}

function modeledElevation(map: MapDefinition, a: VisualCellAudit, old: MapCell): number {
  const x = a.col + .5, y = a.row + .5
  const offsets: Record<ReliefKind, number> = {plain:0,slope:-5,ridge:12,gully:-18,'spoil-tip':38,pit:-20,floodplain:-14,water:-18,undetermined:0}
  if (map.id === 'mining-v1') {
    const key = `${a.col},${a.row}`
    const peaks: Record<string, number> = {'5,7':194,'6,6':187,'5,8':164,'5,9':160,'7,8':162}
    if (peaks[key] !== undefined) return peaks[key]
    const minorSlopes: Record<string, number> = {'4,8':155,'4,9':154,'7,9':154}
    if (minorSlopes[key] !== undefined) return minorSlopes[key]
    if (/склон.*террикон|поднож.*террикон/i.test(a.label)) return 163
    if (a.relief === 'ridge' && /железнодорож|насып/i.test(a.label)) return 154
    return Math.round(148 + 2 * Math.sin(y * .35) + offsets[a.relief])
  }
  if (map.id === 'flat-v1') return 104 + offsets[a.relief]
  if (map.id === 'ravines-v1') return Math.round(152 + 3 * Math.sin(x * .4) + 2 * Math.cos(y * .3) + offsets[a.relief])
  if (map.id === 'floodplain-v1') return Math.round(100 + 2 * Math.sin(y * .3) + offsets[a.relief])
  if (a.relief === 'water') return 88
  if (a.relief === 'floodplain') return 94
  if (a.relief === 'ridge') return 150
  if (a.relief === 'slope') return Math.max(108, old.elevationM + 5)
  if (a.relief === 'gully') return Math.min(108, old.elevationM - 10)
  return old.elevationM
}

/** Fractions below are conservative game coefficients, not measured land-cover
 * percentages. Text always comes from the manually reviewed image inventory. */
function auditedCell(map: MapDefinition, old: MapCell, observation: VisualCellAudit): MapCell {
  const a = { ...observation, features: [...observation.features] }
  const has = (name: string) => a.features.includes(name)
  if (a.relief === 'plain' && has('forest') && !has('field') && !has('grass')) a.relief = 'undetermined'
  const intactForest = has('forest')
  const clearing = /расчист|выруб|редин|гарь|гари|поврежд/i.test(a.label)
  const mixedForest = intactForest && (has('field') || has('grass'))
  const forest = intactForest ? (clearing ? .3 : mixedForest ? .4 : .78) : has('trees') ? .12 : has('scrub') ? .04 : 0
  const built = has('ruins') || has('buildings')
  const buildings = built ? (has('field') || has('grass') ? .22 : .5) : 0
  const rough = a.relief === 'spoil-tip' ? .75 : a.relief === 'pit' ? .6
    : a.relief === 'ridge' ? (/железнодорож/i.test(a.label) ? .12 : .4)
    : a.relief === 'gully' || a.relief === 'slope' ? .25 : clearing ? .2 : 0
  const road = has('road') ? .08 : 0
  // Visible water is not proof that the whole cell has boggy soil.
  const wet = 0
  const water = has('water') ? (/рек|русл|проток|рукав/i.test(a.label) ? 'river' : 'pond') : 'none'
  const structure = has('ruins') ? 'ruins' : has('industrial') && has('buildings') ? 'industrial' : has('buildings') ? 'buildings' : 'none'
  const elevationM = modeledElevation(map, a, old)
  return {
    schemaVersion: 2, knowledge: {...old.knowledge}, visual: a, label: a.label, elevationM,
    composition: {forest,buildings,wet,rough,road},
    effects: {
      movement: (1-.25*forest)*(1-.35*buildings)*(1-.22*rough)*(1+.25*road),
      directDamage: 1-.2*forest-.3*buildings,
      artilleryDamage: (1-.1*forest)*(1-.25*buildings),
      obstructionM: 12*forest+7*buildings,
      construction: 1+.15*rough+.15*buildings,
    },
    layers: {
      surface: rough >= .25 ? 'rough' : 'firm',
      vegetation: forest > .55 ? 'forest' : forest > 0 ? 'sparse' : 'none',
      structures: structure, road: has('road') ? 'road' : 'none', water, passable: true,
      cover: buildings > .35 ? 'strong' : forest > .25 || buildings > .1 ? 'light' : 'none',
      concealment: forest > .55 ? 'strong' : forest > .08 || buildings > .1 ? 'light' : 'none',
      observation: a.relief === 'spoil-tip' || a.relief === 'ridge' && !/железнодорож/i.test(a.label) ? 'extended' : a.relief === 'gully' || a.relief === 'pit' ? 'restricted' : 'normal',
      communications: a.relief === 'spoil-tip' ? 'advantaged' : a.relief === 'gully' || a.relief === 'pit' ? 'restricted' : 'normal',
    },
  }
}

export function applyVisualAudit(map: MapDefinition): MapDefinition {
  const records = (auditData as Record<string, VisualCellAudit[]>)[map.id]
  if (!records || records.length !== map.cols * map.rows) throw new Error(`Incomplete visual audit: ${map.id}`)
  const cells = records.map((record, i) => {
    if (record.col !== i % map.cols || record.row !== Math.floor(i / map.cols) || !record.label) throw new Error(`Misaligned visual audit: ${map.id}:${i}`)
    return auditedCell(map, map.cells[i], record)
  })
  const audited = { ...map, revision: VISUAL_MAP_REVISION, cells, briefing: briefings[map.id] }
  if (map.id === 'flat-v1') audited.description = 'Поля, рощи, поселения и речная ложбина'
  if (map.id === 'flat-v1') audited.artilleryFlankCols = [0,7]
  if (map.id === 'floodplain-v1') audited.artilleryFlankCols = [4,9]
  return auditedHydrology(audited)
}
