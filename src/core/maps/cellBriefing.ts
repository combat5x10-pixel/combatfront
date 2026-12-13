import { getMapDefinition } from './catalog'
import { getMapCell, getCellMovementMultiplier, getDirectDamageTakenMultiplier, getArtilleryDamageTakenMultiplier,
  getTraversalInfo, HEIGHT_ADVANTAGE_METRES, HEIGHT_ATTACK_MULTIPLIER } from './terrain'
import type { MapId } from './types'
import { RELIEF_NAMES } from './visualAudit'

export function getCellBriefing(mapId: MapId, col: number, row: number) {
  const map = getMapDefinition(mapId), cell = getMapCell(mapId, col, row), layers = cell.layers
  const names: string[] = []
  if (!layers.passable) names.push(cell.label ?? 'непроходимые скалы')
  if (layers.structures === 'ruins') names.push('руины')
  if (layers.structures === 'buildings') names.push('застройка')
  if (layers.structures === 'industrial') names.push('промплощадка')
  if (layers.vegetation === 'forest') names.push('лес')
  else if (layers.vegetation === 'sparse') names.push('редколесье')
  if (layers.surface === 'waterlogged') names.push('заболоченный грунт')
  else if (layers.surface === 'soft') names.push('мягкий грунт')
  else if (layers.surface === 'rough') names.push('пересечённая поверхность')
  if (layers.water === 'river') names.push('река / протока')
  if (layers.water === 'pond') names.push('пруд / старица')
  if (layers.road === 'road') names.push('дорога')
  if (!names.length) names.push('открытая местность')
  const approaches = [{dc:0,dr:-1,name:'север'},{dc:1,dr:0,name:'восток'},{dc:0,dr:1,name:'юг'},{dc:-1,dr:0,name:'запад'}]
    .filter(d => col + d.dc >= 0 && col + d.dc < map.cols && row + d.dr >= 0 && row + d.dr < map.rows)
    .map(d => ({name:d.name,...(getMapCell(mapId,col+d.dc,row+d.dr).layers.passable
      ? getTraversalInfo(mapId,{col:col+d.dc,row:row+d.dr},{col,row})
      : {passable:false,speedMultiplier:0,exposureMultiplier:1,crossing:null})}))
  const speeds = approaches.filter(a => a.passable).map(a => Math.round(a.speedMultiplier * 100))
  const speed = Math.round(getCellMovementMultiplier(mapId,col,row)*100)
  const directProtection = Math.round((1-getDirectDamageTakenMultiplier(mapId,col,row))*100)
  const artilleryProtection = Math.round((1-getArtilleryDamageTakenMultiplier(mapId,col,row))*100)
  const lowerTargets = map.cells.some(c => c.layers.passable && cell.elevationM-c.elevationM >= HEIGHT_ADVANTAGE_METRES)
  const comm = layers.communications === 'advantaged' ? 'Хороший · +1 клетка связи'
    : layers.communications === 'restricted' ? 'Ограниченный · −1 клетка связи' : 'Обычный · без поправки'
  const observation = layers.observation === 'extended' ? 'Расширенный · +1 клетка'
    : layers.observation === 'restricted' ? 'Ограниченный · −1 клетка' : 'Обычный'
  return {
    reference:`${String.fromCharCode(65+col)}${row+1}`, title:cell.label ?? names.join(' · '),
    rows:[
      ...(cell.visual ? [{label:'Рельеф',value:RELIEF_NAMES[cell.visual.relief]}] : cell.composition ? [{label:'Покрытие квадрата',value:`Деревья ${Math.round(cell.composition.forest*100)}% · застройка ${Math.round(cell.composition.buildings*100)}% · влажный грунт ${Math.round(cell.composition.wet*100)}%`}] : []),
      ...(cell.visual && layers.water !== 'none' ? [{label:'Вода',value:layers.water === 'river' ? 'Русло / протока в части квадрата' : layers.water === 'pond' ? 'Пруд / старица в части квадрата' : 'Влажный участок'}] : []),
      {label:'Проходимость',value:layers.passable ? layers.water === 'river' || layers.water === 'pond' ? 'По суше; переходы через воду указаны ниже' : 'Проходим' : layers.water === 'river' || layers.water === 'pond' ? 'Непроходим: открытая вода' : 'Непроходим'},
      {label:'Движение',value:layers.passable ? `${speed}% базовой скорости${speeds.length ? `; вход ${Math.min(...speeds)}–${Math.max(...speeds)}%` : '; входов нет'}` : 'Движение невозможно'},
      {label:cell.visual ? 'Игровая высота' : 'Высота',value:`${cell.elevationM} м`},
      {label:'Радиогоризонт',value:comm},
      {label:'Обзор',value:observation},
      {label:'Исходящий огонь',value:lowerTargets ? `+${Math.round((HEIGHT_ATTACK_MULTIPLIER-1)*100)}% по цели ниже на ${HEIGHT_ADVANTAGE_METRES} м и более` : 'Без высотного усиления'},
      {label:'Защита',value:`Прямой урон −${directProtection}%; артиллерийский −${artilleryProtection}%`},
    ],
    approaches:approaches.map(a => `${a.name}: ${!a.passable ? 'закрыт' : a.crossing === 'bridge' ? 'мост' : a.crossing === 'ford' ? 'брод' : a.crossing === 'crossing' ? 'дорожный переход' : 'открыт'}`).join(' · '),
    note:(cell.visual ? 'В описании — видимые объекты. Отметки высоты и проценты — игровые параметры, а не измерения по снимку. ' : cell.composition ? 'Смешанный квадрат: свойства усреднены по покрытию. ' : '') + 'Вход зависит от склона и переправы. Связь и обзор также зависят от высоты, препятствий и второй позиции.',
    movementPercent:speed, directProtection, artilleryProtection,
  }
}
