import { getMapDefinition } from './catalog'
import { getCellMovementMultiplier, getDirectDamageTakenMultiplier, getArtilleryDamageTakenMultiplier, getTraversalInfo } from './terrain'
import { isWorkshopMapId, type MapCell, type MapId, type WorkshopMapId, type AcademyMapId } from './types'

export const cellReference = (index: number): string => `${String.fromCharCode(65 + index % 10)}${Math.floor(index / 10) + 1}`
const indices = (references: string): number[] => references.split(' ').map(ref => (Number(ref.slice(1)) - 1) * 10 + ref.charCodeAt(0) - 65)

/** Editorial context only. Coordinates, modifiers and the complete inventory
 * below are resolved from the same audited map used by the simulation. */
type CatalogLegendId = Exclude<MapId, `brigade-${number}` | WorkshopMapId | AcademyMapId>
const LEGENDS: Record<CatalogLegendId, { story: string; priorities: Array<[string, string, string]> }> = {
  'flat-v1': {
    story: 'Поля и поселения разрезаны речной ложбиной с северо-запада на юго-восток. Здесь маршрут определяется выходами к переправам и участками укрытия. Перепад игровых высот меньше 20 м: усиления прямого огня за высоту на этой карте нет.',
    priorities: [
      ['Узлы переправ', 'D3 D4 E7 F7 F11 G11 H16 H17 I19', 'Переправы связывают части сектора. Несколько соседних переходов могут относиться к одному дорожному узлу; полный список открытых направлений приведён ниже.'],
      ['Поселения на противоположных флангах', 'G1 H2 I3 A13 B14 C15', 'Застройка даёт укрытие, но замедляет продвижение. Между северо-восточным и юго-западным поселениями лежат поля и речная ложбина.'],
      ['Лесные опорные участки', 'A6 J9 B12 F14 I16 A18', 'Защита в этих квадратах выше, чем на открытых полях. Проверьте выход к нужной переправе до развёртывания группы.'],
    ],
  },
  'valley-v1': {
    story: 'Главный рубеж — река между рядами 9 и 10. Центральный мост F и фланговые броды B и I дают три направления перехода. Западные гребни улучшают наблюдение, а руины на подступах к мосту дают укрытие.',
    priorities: [
      ['Три выхода через реку', 'B9 B10 F9 F10 I9 I10', 'Центральный мост быстрее бродов. Остальные семь переходов между рядами 9 и 10 закрыты; переправа делает проходящую группу более уязвимой.'],
      ['Западные гребни', 'D2 D15 C17', 'Отметка 150 м и расширенный обзор. Укрытие слабое: преимущество высоты не означает защиту от ответного огня. Усиление огня действует только по цели минимум на 20 м ниже.'],
      ['Руины на подходах', 'E4 E5 F5 F6 E11 F11 E12 G12 E13', 'Северная группа руин и южный выход с моста позволяют выбирать защищённые промежуточные позиции. Это отдельные квадраты, а не сплошная безопасная зона.'],
      ['Ложбины', 'D16 G14', 'Обзор и связь позиции ограничены. Переход через понижение и удержание позиции внутри него — разные решения.'],
    ],
  },
  'ravines-v1': {
    story: 'Открытые поля разделены ветвящимися балками. Понижения ограничивают обзор и связь, но не образуют непреодолимого рубежа. Северо-восточное и юго-западное сёла дают укрытия, а локальные пруды требуют обхода.',
    priorities: [
      ['Пруды и закрытые направления', 'C3 I9 I10 H16 H17', 'C3 непроходим целиком. У I9 и H16–H17 остаются сухие части; закрыты переходы I9↔I10 и H16↔H17. Не путайте водный край с полной блокировкой квадрата.'],
      ['Центральный узел балок', 'E5 D6 E7 F8 H8 E10 D11', 'Ветви балки разделяют направления движения и снижают обзор и связь. Само понижение почти не защищает от огня; учитывайте деревья и здания в конкретной клетке.'],
      ['Южная ветвь и дворы', 'A12 C13 D14 E15 F16 G16', 'У D14 понижение сочетается с дворами: укрытие лучше, чем в открытой балке, но ограничения наблюдения сохраняются.'],
      ['Два поселения', 'H1 I3 J4 I5 A14 B15 C16 C17', 'Группы застройки на противоположных сторонах поля дают промежуточные позиции. Подступы между ними проходят через открытые поля и балки.'],
    ],
  },
  'mining-v1': {
    story: 'Два крупных террикона поднимаются над центральной промзоной. Они улучшают обзор и связь, но почти не дают укрытия. Ниже лежат породные отвалы, промышленные корпуса и диагональная железнодорожная насыпь; лесистые балки ограничивают наблюдение.',
    priorities: [
      ['Главные терриконы', 'F8 G7', 'F8 — 194 м, G7 — 187 м. Обзор и связь позиции получают +1 клетку. На F8 нет защиты от прямого или артиллерийского огня: открытая вершина требует прикрытия.'],
      ['Низкие отвалы и склоны', 'F9 F10 H9 F7 E8 G8 E9 E10 H10', 'Отвалы F9, F10 и H9 также расширяют обзор и связь. Склоны — отдельные квадраты. Высотное усиление огня зависит от разницы с целью, а не от названия «террикон».'],
      ['Промышленные корпуса', 'G6 H7 D8 G8 G9 C11 D11 H17', 'Корпуса дают укрытие, которого нет на открытой вершине. Промплощадка может сочетаться с полем, насыпью или склоном; действующие значения указаны у каждого квадрата.'],
      ['Диагональная железнодорожная насыпь', 'I5 I6 H7 H8 G9 G10 F11 F12 E13 D14 C15 C16 B17 A18', 'Насыпь проходит через сектор, но не является непроходимой стеной и сама не даёт бонуса связи или обзора. Скорость зависит от соседствующих зданий и растительности.'],
      ['Пруд и понижения', 'C2 C3 E11 G12 E16 F18', 'C2 — непроходимый пруд; C3 — проходимый берег. В балках падают обзор и связь. Южная балка у E16 заметно ниже центральных отвалов.'],
    ],
  },
  'floodplain-v1': {
    story: 'Главный манёвр проходит через центральный лес, расчистки и восточные поля. Западная река образует излучины и старицы; готовых переправ через основное русло нет. Лес даёт укрытие, а вырубки образуют более открытые промежутки.',
    priorities: [
      ['Западная река и южный изгиб', 'B7 A8 B16 A18 B18 A19 C18 C19 C20', 'Открытых переправ нет. У C19–C20 сохраняется суша, но отдельные направления пересечены руслом. Артиллерия использует сухие фланги E и J.'],
      ['Сомкнутый лес', 'E1 F1 G1 F2 E3 F4 E5 D7 E7 E8 F10 B13 F13 D15 F15', 'Лес снижает входящий урон и скорость, а также ограничивает дальнюю видимость. Защита не означает, что группа скрыта от соседнего противника.'],
      ['Расчистки внутри леса', 'F9 F18 F12', 'F9 и F18 защищают заметно слабее сомкнутого леса. F12 — лес с краем поляны; переход между этими квадратами меняет условия боя.'],
      ['Лесистые понижения и восточные поселения', 'D4 D12 E12 D19 J2 H3 I3 J3 G16 H16 G17 I18', 'Ложбины снижают собственный обзор и связь. Восточная застройка даёт другой вариант укрытия, а открытые поля между ней и лесом почти не защищают.'],
    ],
  },
  'workshop-preview': { story: 'Авторская карта одного района.', priorities: [] },
  'highlands-v1': { story: 'Архивная карта с горными проходами и оврагом. Параметры ниже относятся к её сохранённой версии.', priorities: [] },
}

export function getOperationalBriefing(mapId: MapId) {
  const map = getMapDefinition(mapId)
  const brigade=mapId.startsWith('brigade-')
  const districtStories=[
    'Северный карьер и каменные высоты сменяются лесистыми склонами и южной застройкой. Сравните обзор с защитой: открытая вершина карьера уязвима для огня.',
    'Озеро разрезает восточную часть района. Лесной пояс даёт укрытия, но ограничивает наблюдение; обход водных клеток определяет направление манёвра.',
    'Водораздел сочетает восточную гряду и лесистое понижение. Локальные водные клетки закрывают часть западных подходов; проверяйте каждый переход.',
    'Шахтный промрайон: уступы, промышленные позиции и южные породные отвалы. Здесь свои координаты терриконов и проходов — они отличаются от одиночной карты «Шахтная окраина».',
    'Речная дуга ограничивает южные и восточные подходы. Севернее лежат руины и лесные участки; доступ к переправам важнее прямой линии до цели.',
    'Мост и пойма разделяют район водным рубежом. Центральные переходы и восточная дорога связывают поселения с низкими седловинами; проверяйте доступность обеих клеток переправы.',
    'Южный уступ поднимается над лесом и озёрными скалами. Высоты дают наблюдение, а водные клетки на востоке ограничивают обход.',
    'Озёрная гряда: западный водоём, скальные берега и южный лес. Открытые вершины и укрытые нижние позиции решают разные задачи.',
    'Крайний южный рубеж: гряда, северные поселения и густой лес. Дорожная сеть редкая; резерву особенно важно заранее выбрать проходимый маршрут.',
  ]
  const point = (index: number) => {
    const cell = map.cells[index], col = index % map.cols, row = Math.floor(index / map.cols)
    return {
      index, reference: cellReference(index), label: cell.label ?? 'Открытая местность',
      elevation: cell.elevationM, passable: cell.layers.passable,
      speed: Math.round(getCellMovementMultiplier(mapId, col, row) * 100),
      protection: Math.round((1 - getDirectDamageTakenMultiplier(mapId, col, row)) * 100),
      artilleryProtection: Math.round((1 - getArtilleryDamageTakenMultiplier(mapId, col, row)) * 100),
      observation: cell.layers.observation === 'extended' ? '+1' : cell.layers.observation === 'restricted' ? '−1' : '0',
      communications: cell.layers.communications === 'advantaged' ? '+1' : cell.layers.communications === 'restricted' ? '−1' : '0',
    }
  }
  const categories: Array<[string, (cell: MapCell) => boolean]> = [
    ['Терриконы и породные отвалы', c => c.visual?.relief === 'spoil-tip'],
    ['Гребни и насыпи', c => c.visual?.relief === 'ridge'],
    ['Склоны и уступы', c => c.visual?.relief === 'slope'],
    ['Балки и выемки', c => c.visual?.relief === 'gully' || c.visual?.relief === 'pit'],
    ['Пойма и вода', c => c.layers.water !== 'none' || c.visual?.relief === 'floodplain'],
    ['Промышленные корпуса', c => c.layers.structures === 'industrial'],
    ['Руины', c => c.layers.structures === 'ruins'],
    ['Застройка', c => c.layers.structures === 'buildings'],
    ['Лес и редколесье', c => c.layers.vegetation !== 'none'],
    ['Дороги', c => c.layers.road !== 'none'],
  ]
  const districtPriorities=categories.slice(0,9).map(([title,test])=>({title,meaning:'Сравните действующие свойства этих квадратов и открытые входы. Указанные значения используются в бою.',points:map.cells.flatMap((c,i)=>test(c)?[point(i)]:[]).slice(0,12)})).filter(g=>g.points.length)
  const legend=LEGENDS[isWorkshopMapId(mapId)||mapId.startsWith('academy-')?'workshop-preview':brigade?'mining-v1':mapId as CatalogLegendId]
  return {
    story: brigade?districtStories[Number(mapId.split('-')[1])]:legend.story,
    priorities: brigade?districtPriorities:legend.priorities.map(([title, references, meaning]) => ({ title, meaning, points: indices(references).map(point) })),
    groups: categories.map(([title, predicate]) => ({ title, points: map.cells.flatMap((cell, i) => predicate(cell) ? [point(i)] : []) })).filter(g => g.points.length),
    allPoints: map.cells.map((_, i) => point(i)),
    blocked: map.cells.flatMap((cell, i) => !cell.layers.passable ? [point(i)] : []),
    crossings: map.edges.filter(e => e.crossing !== null&&getTraversalInfo(mapId,e.a,e.b).passable&&getTraversalInfo(mapId,e.b,e.a).passable).map(edge => {
      const forward = getTraversalInfo(mapId, edge.a, edge.b), reverse = getTraversalInfo(mapId, edge.b, edge.a)
      return { a: point(edge.a.row * map.cols + edge.a.col), b: point(edge.b.row * map.cols + edge.b.col),
        name: edge.crossing === 'bridge' ? 'Мост' : edge.crossing === 'ford' ? 'Брод' : 'Дорожный переход',
        forwardSpeed: Math.round(forward.speedMultiplier * 100), reverseSpeed: Math.round(reverse.speedMultiplier * 100),
        exposure: Math.round((forward.exposureMultiplier - 1) * 100) }
    }),
    closedEdges: map.edges.filter(e => e.crossing === null).map(e => ({ a: point(e.a.row * map.cols + e.a.col), b: point(e.b.row * map.cols + e.b.col) })),
    artilleryFlanks: (map.artilleryFlankCols ?? [0, 9]).map(c => String.fromCharCode(65 + c)).join(' и '),
  }
}
