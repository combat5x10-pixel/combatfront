// Builds the doctrine library (owner spec of 14 December 2026, section 8) from
// its single trilingual source in src/game/doctrine/source/:
//   src/game/doctrine/library.json          Russian runtime library, verified examples only
//                                           (client report chunk fetches it lazily; the AI
//                                           context on the server cites from it)
//   src/game/doctrine/catalog.ts            principle names and rule titles for detectors
//   src/i18n/catalogs/doctrine-library.json Ukrainian and English rows (reports pack)
//   docs/doctrine-library-2026-12-14.md     readable copy in three languages for proofreading
// `--check` fails when a generated file differs from the source.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { SOURCES } from '../src/game/doctrine/source/sources.mjs'
import { EXAMPLES } from '../src/game/doctrine/source/examples.mjs'
import { PRINCIPLES } from '../src/game/doctrine/source/principles.mjs'
import { RULES } from '../src/game/doctrine/source/rules.mjs'
import { EXPLAIN } from '../src/game/doctrine/source/explain.mjs'

const root = resolve(import.meta.dirname, '..')
const check = process.argv.includes('--check')
export const LIBRARY_REVISION = 1

// ---- Validation -------------------------------------------------------------
const errors = []
const tri = (value, where) => { if (!Array.isArray(value) || value.length !== 3 || value.some(v => typeof v !== 'string' || !v.trim())) errors.push(`${where}: three non-empty texts required`) }
// Eras (owner feedback of 17 December 2026): modern 2014–2026, postwar 1945–2013,
// classic up to 1945; reports prefer them in that order.
const ERAS = { modern: [2014, 2026], postwar: [1945, 2013], classic: [-3000, 1945] }
const ERA_RANK = { modern: 0, postwar: 1, classic: 2 }
for (const [id, e] of Object.entries(EXAMPLES)) {
  tri(e.text, `example ${id}`); tri(e.title, `example ${id}.title`)
  if (!ERAS[e.era]) errors.push(`example ${id}: era`)
  else if (e.year < ERAS[e.era][0] || e.year > ERAS[e.era][1]) errors.push(`example ${id}: year ${e.year} outside era ${e.era}`)
  if (!e.sources?.length || e.sources.some(u => !/^https?:\/\//.test(u))) errors.push(`example ${id}: citable source URL required`)
}
const principleIds = new Set(PRINCIPLES.map(p => p.id))
if (PRINCIPLES.length !== 14) errors.push('14 principles required')
for (const p of PRINCIPLES) {
  tri(p.name, p.id); tri(p.formulation, p.id)
  if (!SOURCES[p.source]) errors.push(`${p.id}: unknown source`)
  for (const id of p.examples) if (!EXAMPLES[id]) errors.push(`${p.id}: unknown example ${id}`)
}
const ruleIds = new Set()
for (const rule of RULES) {
  if (ruleIds.has(rule.id)) errors.push(`duplicate rule ${rule.id}`)
  ruleIds.add(rule.id)
  if (!principleIds.has(rule.principle)) errors.push(`${rule.id}: unknown principle`)
  if (!['start', 'opening', 'turning', 'finale'].includes(rule.phase)) errors.push(`${rule.id}: phase`)
  if (!['all', 'fortification', 'comms'].includes(rule.mechanics)) errors.push(`${rule.id}: mechanics`)
  if (!SOURCES[rule.source?.key]) errors.push(`${rule.id}: unknown source`)
  for (const key of ['title', 'formulation', 'comply', 'violate', 'counter', 'task']) tri(rule[key], `${rule.id}.${key}`)
  for (const { id, link } of rule.examples) { if (!EXAMPLES[id]) errors.push(`${rule.id}: unknown example ${id}`); tri(link, `${rule.id}.link ${id}`) }
  if (new Set(rule.examples.map(x => x.id)).size !== rule.examples.length) errors.push(`${rule.id}: duplicate example`)
  // Post-1945 verified examples: two for rules with a detector, one for the others.
  const recent = rule.examples.filter(x => EXAMPLES[x.id]?.verified && EXAMPLES[x.id].era !== 'classic').length
  if (recent < (rule.detector ? 2 : 1)) errors.push(`${rule.id}: needs ${rule.detector ? 2 : 1} verified post-1945 examples, has ${recent}`)
  if (rule.deviation) { tri(rule.deviation.text, `${rule.id}.deviation`); if (!EXAMPLES[rule.deviation.example]) errors.push(`${rule.id}: unknown deviation example`) }
}
// Explanation templates (detectors revision 2): each key names a detector rule;
// every language uses the same placeholders.
const detectorRules = new Set(RULES.filter(r => r.detector).map(r => r.id))
for (const [key, texts] of Object.entries(EXPLAIN)) {
  tri(texts, `explain ${key}`)
  if (!/^P\d+\.\d+\.[ws][cvd]\d?$/.test(key) || !detectorRules.has(key.split('.').slice(0, 2).join('.'))) errors.push(`explain ${key}: unknown rule or key`)
  const marks = texts.map(x => (x.match(/\{\d+\}/g) ?? []).sort().join())
  if (marks.some(m => m !== marks[0])) errors.push(`explain ${key}: placeholders differ between languages`)
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }

// ---- Runtime library (Russian, verified only) ---------------------------------
const verified = id => EXAMPLES[id]?.verified === true
const usedExamples = new Set()
const keep = ids => ids.filter(verified).map(id => (usedExamples.add(id), id))
/** Verified examples of a rule, modern first (stable within an era). */
const ordered = list => list.filter(x => verified(x.id)).sort((a, b) => ERA_RANK[EXAMPLES[a.id].era] - ERA_RANK[EXAMPLES[b.id].era])
const library = {
  revision: LIBRARY_REVISION,
  date: '2026-12-17',
  sources: SOURCES,
  principles: PRINCIPLES.map(p => ({ id: p.id, name: p.name[0], formulation: p.formulation[0], source: p.source, examples: keep(p.examples) })),
  rules: RULES.map(rule => {
    const deviation = rule.deviation && verified(rule.deviation.example) ? (usedExamples.add(rule.deviation.example), { example: rule.deviation.example, text: rule.deviation.text[0] }) : null
    return { id: rule.id, principle: rule.principle, phase: rule.phase, mechanics: rule.mechanics, detector: rule.detector, source: rule.source,
      title: rule.title[0], formulation: rule.formulation[0], comply: rule.comply[0], violate: rule.violate[0], counter: rule.counter[0], task: rule.task[0],
      examples: keep(ordered(rule.examples).map(x => x.id)),
      // «How this relates to your battle»: one line per example, shown with the collapsed example.
      links: Object.fromEntries(ordered(rule.examples).map(x => [x.id, x.link[0]])), deviation }
  }),
  examples: {},
  // Why/should templates of the review; the detectors store keys and measured values.
  explain: Object.fromEntries(Object.entries(EXPLAIN).map(([key, texts]) => [key, texts[0]])),
}
for (const id of Object.keys(EXAMPLES).filter(id => usedExamples.has(id)).sort()) {
  const e = EXAMPLES[id]
  library.examples[id] = { era: e.era, year: e.year, title: e.title[0], text: e.text[0], sources: e.sources }
}

// ---- Catalog (names and titles used by detectors without the full library) ----
const catalogTs = `// Generated by scripts/build-doctrine-library.mjs from src/game/doctrine/source. Do not edit.
export const DOCTRINE_LIBRARY_REVISION = ${LIBRARY_REVISION} as const
export type DoctrinePhase = 'start' | 'opening' | 'turning' | 'finale'
export type DoctrineMechanics = 'all' | 'fortification' | 'comms'
export const DOCTRINE_PRINCIPLES: Readonly<Record<string, string>> = ${JSON.stringify(Object.fromEntries(PRINCIPLES.map(p => [p.id, p.name[0]])), null, 1)}
// Rule titles and texts live in library.json (lazy report asset) to keep the precached shell small.
export const DOCTRINE_RULES: Readonly<Record<string, { principle: string; phase: DoctrinePhase; mechanics: DoctrineMechanics }>> = ${JSON.stringify(Object.fromEntries(RULES.map(r => [r.id, { principle: r.principle, phase: r.phase, mechanics: r.mechanics }])), null, 1)}
`

// ---- Translation rows ----------------------------------------------------------
const rows = new Map()
const row = t => { if (!rows.has(t[0])) rows.set(t[0], t) }
for (const p of PRINCIPLES) { row(p.name); row(p.formulation) }
for (const rule of RULES) {
  for (const key of ['title', 'formulation', 'comply', 'violate', 'counter', 'task']) row(rule[key])
  if (rule.deviation) row(rule.deviation.text)
  for (const x of rule.examples) row(x.link)
}
for (const e of Object.values(EXAMPLES)) { row(e.title); row(e.text) }
for (const texts of Object.values(EXPLAIN)) row(texts)
const catalogJson = JSON.stringify([...rows.values()], null, 2) + '\n'

// ---- Proofreading document ------------------------------------------------------
const LANGS = [['RU', 0], ['UK', 1], ['EN', 2]]
const md = []
const ERA_LABEL = { modern: '2014–2026', postwar: '1945–2013', classic: 'до 1945' }
const byEra = era => Object.values(EXAMPLES).filter(e => e.era === era).length
md.push('# Библиотека доктрины «Комбата» — 14 декабря 2026 (примеры пересмотрены 17 декабря 2026)', '',
  `Ревизия библиотеки: ${LIBRARY_REVISION}. Сгенерировано \`scripts/build-doctrine-library.mjs\` из \`src/game/doctrine/source/\`; правки вносить в источник, затем перезапустить скрипт.`, '',
  `Принципов: ${PRINCIPLES.length}. Частных правил: ${RULES.length} (детекторов разбора: ${RULES.filter(r => r.detector).length}). Исторических примеров: ${Object.keys(EXAMPLES).length}, из них проверено: ${Object.values(EXAMPLES).filter(e => e.verified).length}.`, '',
  `По эпохам: 2014–2026 — ${byEra('modern')}, 1945–2013 — ${byEra('postwar')}, до 1945 — ${byEra('classic')}. В отчёте пример показывается свёрнутым: заголовок «место, год» и строка «связь с вашим боем»; раскрывается полный текст. Порядок показа: сначала 2014–2026, затем 1945–2013, затем более ранние войны.`, '',
  'Примеры с пометкой «НЕ ПОДТВЕРЖДЁН» в разборы и подсказки модели не попадают. Факты примеров сверены 14.12.2026 и 17.12.2026 по указанным страницам. Владельцу — вычитать до публикации.', '')
md.push('## Источники', '')
for (const [key, s] of Object.entries(SOURCES)) md.push(`- \`${key}\` — ${s.author}, *${s.title}*, ${s.year < 0 ? 'ок. V в. до н. э.' : s.year}. ${s.url}`)
md.push('')
const exampleLine = (id, link) => {
  const e = EXAMPLES[id]
  return [`- **${e.title[0]}** (\`${id}\`, ${ERA_LABEL[e.era]}, ${e.year})${e.verified ? '' : ' — **НЕ ПОДТВЕРЖДЁН**' + (e.note ? `: ${e.note}` : '')}`,
    ...(link ? LANGS.map(([l, i]) => `  - Связь с боем, ${l}: ${link[i]}`) : []),
    `  - Заголовок: ${e.title[1]} / ${e.title[2]}`,
    ...LANGS.map(([l, i]) => `  - ${l}: ${e.text[i]}`), `  - Источники: ${e.sources.join(' ; ')}`]
}
for (const p of PRINCIPLES) {
  md.push(`## ${p.id.replace('P', 'П')}. ${p.name[0]} / ${p.name[1]} / ${p.name[2]}`, '')
  for (const [l, i] of LANGS) md.push(`- ${l}: ${p.formulation[i]}`)
  md.push(`- Источник: \`${p.source}\``, `- Примеры: ${p.examples.join(', ')}`, '')
  for (const rule of RULES.filter(r => r.principle === p.id)) {
    md.push(`### ${rule.id} ${rule.title[0]} / ${rule.title[1]} / ${rule.title[2]}`, '',
      `Фаза: ${rule.phase}; механика: ${rule.mechanics}; детектор: ${rule.detector ? 'да' : 'нет'}; источник: \`${rule.source.key}\`${rule.source.note ? ` (${rule.source.note})` : ''}.`, '')
    for (const [label, key] of [['Формулировка', 'formulation'], ['Соблюдение', 'comply'], ['Нарушение', 'violate'], ['Как переиграть противника', 'counter'], ['Задание', 'task']]) {
      md.push(`**${label}**`, '')
      for (const [l, i] of LANGS) md.push(`- ${l}: ${rule[key][i]}`)
      md.push('')
    }
    md.push('**Исторические примеры** (в порядке показа)', '', ...[...rule.examples].sort((a, b) => ERA_RANK[EXAMPLES[a.id].era] - ERA_RANK[EXAMPLES[b.id].era]).flatMap(x => exampleLine(x.id, x.link)), '')
    if (rule.deviation) {
      md.push('**Удачное отступление от правила**', '', ...exampleLine(rule.deviation.example))
      for (const [l, i] of LANGS) md.push(`  - Почему сработало, ${l}: ${rule.deviation.text[i]}`)
      md.push('')
    } else md.push('**Удачное отступление от правила:** проверенного примера пока нет.', '')
  }
}
const unused = Object.keys(EXAMPLES).filter(id => !PRINCIPLES.some(p => p.examples.includes(id)) && !RULES.some(r => r.examples.some(x => x.id === id) || r.deviation?.example === id))
if (unused.length) md.push('## Примеры вне правил', '', 'В разборы не попадают; хранятся для вычитки.', '', ...unused.flatMap(id => exampleLine(id)), '')
md.push('## Пояснения разбора (детекторы, ревизия 2)', '',
  'Ключ: правило.часть+вариант — w «почему такой вывод», s «как надо было / почему сработало»; c соблюдено, v нарушено, d отступление оправдалось. {n} — значения из боя.', '')
for (const [key, texts] of Object.entries(EXPLAIN)) md.push(`- **${key}**`, ...LANGS.map(([l, i]) => `  - ${l}: ${texts[i]}`))
md.push('')
const mdText = md.join('\n')

const outputs = [
  [join(root, 'src/game/doctrine/library.json'), JSON.stringify(library) + '\n'],
  [join(root, 'src/game/doctrine/catalog.ts'), catalogTs],
  [join(root, 'src/i18n/catalogs/doctrine-library.json'), catalogJson],
  [join(root, 'docs/doctrine-library-2026-12-14.md'), mdText],
]
let stale = []
for (const [path, text] of outputs) {
  if (check) { if (!existsSync(path) || readFileSync(path, 'utf8').replace(/\r\n/g, '\n') !== text) stale.push(path) }
  else writeFileSync(path, text)
}
if (stale.length) { console.error('Doctrine library outputs are stale:\n' + stale.join('\n')); process.exit(1) }
console.log(`Doctrine library: ${PRINCIPLES.length} principles, ${RULES.length} rules, ${Object.keys(EXAMPLES).length} examples (${Object.values(EXAMPLES).filter(e => e.verified).length} verified), ${rows.size} translation rows${check ? ' — up to date' : ''}.`)
