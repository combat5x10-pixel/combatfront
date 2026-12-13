import {workshopLanguageTerms,workshopWords} from './workshopLanguage'
export type WorkshopVisual = 'open' | 'field' | 'woods' | 'water' | 'wetland' | 'rock' | 'sand'
  | 'road' | 'rail' | 'bridge' | 'trail' | 'building' | 'industry'

export interface WorkshopItem {
  id: string
  label: string
  visual: WorkshopVisual
  mark: string
  linear: boolean
  /** Canonical aliases; translated input aliases are added by workshopTerms. */
  terms: string[]
}

function item(id: string, label: string, visual: WorkshopVisual, terms = '', mark = '', linear = false): WorkshopItem {
  return { id, label, visual, terms: terms.split('|').filter(Boolean), mark, linear }
}

export const CATALOG = {
  bases: [
    item('steppe', 'Степь', 'open'),
    item('fields', 'Поля и луга', 'field'),
    item('forest-steppe', 'Лесостепь', 'woods'),
    item('woodland', 'Лесной массив', 'woods'),
    item('hills', 'Холмистая равнина', 'open'),
    item('ravines', 'Овражная местность', 'rock'),
    item('mountains', 'Гористая местность', 'rock'),
    item('plateau', 'Плато перед низиной', 'rock'),
    item('river-valley', 'Речная долина', 'water'),
    item('lakes', 'Озёрный край', 'water'),
    item('marshes', 'Болотистая пойма', 'wetland'),
    item('coast', 'Морское побережье', 'sand'),
    item('dunes', 'Песчаные дюны', 'sand'),
    item('quarries', 'Карьерный район', 'rock'),
  ],
  infrastructure: [
    item('road', 'Дорога', 'road', 'дорог|дорогу|дорогой', '', true),
    item('highway', 'Шоссе', 'road', 'шоссе|автострад|магистрал', '', true),
    item('dirt-road', 'Просёлочная дорога', 'trail', 'проселоч* дорог|грунтов* дорог|проселоч* троп|проселоч|проселк|грунтов', '', true),
    item('footpath', 'Тропа', 'trail', 'троп|тропин', '', true),
    item('railway', 'Железнодорожная ветка', 'rail', 'железнодорожн* ветк|железн* дорог|жд|ж д|рельс', '', true),
    item('bridge', 'Мост', 'bridge', 'мост', '', true),
    item('crossing', 'Переправа неуточнённого типа', 'bridge', '', '?', true),
    item('ford', 'Брод', 'bridge', 'брод', '≈', true),
    item('tunnel', 'Тоннель', 'road', 'тоннел|туннел', '∩', true),
    item('viaduct', 'Виадук', 'bridge', 'виадук|путепровод|эстакад', '', true),
    item('station', 'Железнодорожная станция', 'rail', 'железнодорожн* станц|вокзал|станци', 'Ж'),
    item('depot', 'Депо', 'industry', 'депо', 'Д'),
    item('plant', 'Завод', 'industry', 'завод|фабрик', 'З'),
    item('warehouse', 'Склады', 'industry', 'склад|ангар', 'С'),
    item('mine', 'Шахта', 'industry', 'шахт', 'Ш'),
    item('sawmill', 'Лесопилка', 'industry', 'лесопил|лесопильн', 'Л'),
    item('powerplant', 'Электростанция', 'industry', 'электростанц|тэц|подстанц', 'Э'),
    item('silo', 'Элеватор', 'industry', 'элеватор|зернохранил', 'Эл'),
    item('farm', 'Ферма', 'building', 'ферм|животновод', 'Ф'),
    item('port', 'Порт', 'industry', 'порт|пристан', 'П'),
    item('dam', 'Плотина', 'bridge', 'плотин|дамб', 'Пл', true),
    item('airfield', 'Аэродром', 'industry', 'аэродром|аэропорт', 'А'),
    item('ruin', 'Развалины', 'building', 'руин|развалин', 'Р'),
  ],
  settlements: [
    item('farmstead', 'Хутор', 'building', 'хутор', 'Х'),
    item('hamlet', 'Маленький посёлок', 'building', 'маленьк* посел|мал* посел|поселок|поселк', 'П'),
    item('village', 'Село', 'building', 'село|села|деревн', 'С'),
    item('township', 'Посёлок городского типа', 'building', 'посел* городск* тип|пгт', 'Пг'),
    item('town', 'Малый город', 'building', 'мал* город|городок', 'М'),
    item('city', 'Средний город', 'building', 'средн* город|город', 'Г'),
    item('large-city', 'Большой город', 'building', 'больш* город|крупн* город', 'Г'),
    item('metro', 'Мегаполис', 'building', 'мегаполис', 'Мг'),
  ],
  features: [
    item('hill', 'Возвышенность', 'rock', 'возвыш|холм|высот', '⌃'),
    item('ridge', 'Гребень', 'rock', 'гребен|гребн|хребет', '⌃', true),
    item('gully', 'Овраг', 'rock', 'овраг|балк', '∨', true),
    item('basin', 'Низина', 'open', 'низин|впадин|ложбин'),
    item('cliff', 'Обрыв', 'rock', 'обрыв|утес|отвес', '⌁'),
    item('pit', 'Яма', 'rock', 'яма|яму|ямы|котлован', '○'),
    item('embankment', 'Насыпь', 'rock', 'насып', '⌃', true),
    item('spoil', 'Террикон', 'rock', 'террикон|отвал', '△'),
    item('quarry', 'Карьер', 'rock', 'карьер', '◌'),
    item('boulder', 'Каменистая осыпь', 'rock', 'осып|валун|каменист'),
    item('lake', 'Озеро', 'water', 'озер'),
    item('pond', 'Пруд', 'water', 'пруд'),
    item('river', 'Река', 'water', 'река|реку|реки|рекой|речк|русл', '', true),
    item('stream', 'Ручей', 'water', 'ручей|ручь|ручья', '', true),
    item('marsh', 'Болото', 'wetland', 'болот|топь'),
    item('flood-meadow', 'Заливной луг', 'wetland', 'заливн* луг|пойм'),
    item('sandbank', 'Песчаная отмель', 'sand', 'отмел|пляж|песок'),
    item('wood', 'Лес', 'woods', 'лес|лесом|лесн* массив'),
    item('grove', 'Роща', 'woods', 'рощ|редколес|лесополос'),
    item('scrub', 'Кустарник', 'woods', 'кустар|заросл|куст'),
    item('crop', 'Поле', 'field', 'поле|поля|пашн'),
    item('orchard', 'Фруктовый сад', 'woods', 'сад|фруктов'),
    item('meadow', 'Луг', 'open', 'луг|лужайк|поляна'),
  ],
} satisfies Record<string, WorkshopItem[]>

const paintItems = [...CATALOG.features, ...CATALOG.settlements, ...CATALOG.infrastructure]
export const itemById = new Map([...CATALOG.bases, ...paintItems].map(entry => [entry.id, entry]))

export const workshopTerms=(tool:WorkshopItem):string[]=>[...tool.terms,...(workshopLanguageTerms[tool.id]??[])]

interface Phrase { id: string; stems: string[] }
const phrases: Phrase[] = paintItems.flatMap(tool => workshopTerms(tool).map(term => ({ id: tool.id, stems: workshopWords(term) })))
  .sort((a, b) => b.stems.length - a.stems.length || b.stems.join('').length - a.stems.join('').length)

/** Longer matches claim their words before the generic "город"/"дорога" entries. */
export function matchTools(text: string): string[] {
  const input = workshopWords(text)
  const matches: string[] = []
  for (let pos = 0; pos < input.length; pos++) {
    const phrase = phrases.find(entry => entry.stems.every((stem, offset) => input[pos + offset]?.startsWith(stem)))
    if (phrase) {
      if (!matches.includes(phrase.id)) matches.push(phrase.id)
      pos += phrase.stems.length - 1
    }
  }
  return matches
}
