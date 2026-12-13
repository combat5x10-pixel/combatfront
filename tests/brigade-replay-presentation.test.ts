import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createBrigade, tickBrigade } from '../src/game/brigade/model'
import { applyBrigadeArtilleryCommand } from '../src/game/brigade/artillery'
import { recordBrigadeStep, brigadeReplayField } from '../src/game/brigade/debrief'
import { brigadeEndingText, createBrigadeReplayPresentation, BRIGADE_IMPACT_SECONDS } from '../src/game/brigade/replay-presentation'
import { drawBrigadeImpacts } from '../src/game/brigade/artillery-effects'

function decisiveStrike() {
  const s = createBrigade({ count: 9, seed: 731, difficulty: 'basic', officers: 'people' })
  const g = s.sectors[6].game
  g.blueArt.hp = 1; g.blueArt.x = 3; g.blueArt.y = 19
  g.outposts = []; g.columns = []
  s.time = 342.6; recordBrigadeStep(s)
  s.time = 342.7
  assert.equal(applyBrigadeArtilleryCommand(s, { side: 'red', sector: -1 }, {
    type: 'brigade-fire', sector: 6, mode: 'precision', to: { col: 3, row: 19 }, shot: 1, commandId: 'replay-regression:1',
  }), null)
  const humans = new Set(s.sectors.flatMap((_, i) => [`blue:${i}`, `red:${i}`]))
  tickBrigade(s, .05, humans, [])
  return s
}

test('lethal brigade impact without infantry or a local projectile remains visible in the archived replay', () => {
  const s = decisiveStrike(), g = s.sectors[6].game
  assert.equal(s.winner, 'red'); assert.deepEqual(s.lostSectors, [6])
  assert.equal(g.blueArt.neutralizedBy, 'shell')
  assert.equal(g.columns.length + g.outposts.length + g.projectiles.length, 0)
  const archive = JSON.parse(JSON.stringify(s.recording!))
  const before = JSON.stringify(archive)
  const presentation = createBrigadeReplayPresentation(archive, 'blue')
  assert.equal(brigadeReplayField(archive, 6, 342.69, 'blue')!.blueArt.hp, 1)
  const end = brigadeReplayField(archive, 6, archive.durationSeconds, 'blue')!
  assert.equal(end.blueArt.hp, 0); assert.equal(end.blueArt.neutralizedBy, 'shell')
  assert.ok(end.damageNumbers.length > 0, 'the final impact damage is retained')
  assert.equal(presentation.strikesAt(342.69, 6).length, 0, 'no effect before the recorded impact')
  assert.equal(presentation.strikesAt(342.7, 6).length, 1)
  assert.equal(presentation.strikesAt(342.7, 5).length, 0, 'no strike in a different district')
  assert.equal(presentation.strikesAt(342.7 + BRIGADE_IMPACT_SECONDS + .01, 6).length, 0)
  assert.match(presentation.captionAt(archive.durationSeconds, 6), /5:42 · РО 07: ваша артиллерия уничтожена бригадным артиллерийским ударом \(D20\)/)
  assert.doesNotMatch(presentation.ending, /захвачена|Фронт прорван|brigade:|br-/)
  assert.equal(presentation.captionAt(archive.durationSeconds, -1), presentation.ending)
  assert.equal(JSON.stringify(archive), before, 'viewing and seeking never reapply damage or change the archive')
})

test('old recordings without damage overlays still render their saved strike, including the terminal frame', () => {
  const s = decisiveStrike(), archive = JSON.parse(JSON.stringify(s.recording!))
  for (const frame of archive.frames) delete frame.damageNumbers
  const presentation = createBrigadeReplayPresentation(archive, 'blue')
  const commands: { method: string; args: number[] }[] = []
  const ctx = new Proxy({}, { get: (_target, method: string) => (...args: number[]) => commands.push({ method, args }), set: () => true }) as CanvasRenderingContext2D
  drawBrigadeImpacts(ctx, presentation.strikesAt(archive.durationSeconds, 6), archive.durationSeconds,
    (_sector, col, row) => ({ x: col * 10 + 5, y: row * 10 + 5 }), 10, 10)
  assert.deepEqual(commands.find(c => c.method === 'fillRect')?.args, [30, 190, 10, 10], 'the exact impacted cell is drawn')
  assert.ok(commands.some(c => c.method === 'arc'), 'an impact pulse is visible')
  assert.equal(brigadeReplayField(archive, 6, archive.durationSeconds, 'blue')!.damageNumbers.length, 0)
})

test('neutralization labels distinguish capture, local shell and missing evidence', () => {
  const s = decisiveStrike(), r = s.recording!, e = r.sectors.blue[6]
  r.events = r.events.filter(event => !event.strike)
  assert.match(brigadeEndingText(r, 'blue'), /уничтожена артиллерийским огнём/)
  assert.doesNotMatch(brigadeEndingText(r, 'blue'), /бригадным/)
  e.neutralizedBy = 'capture'
  assert.match(brigadeEndingText(r, 'red'), /вражеская артиллерия захвачена наземной группой/)
  e.neutralizedBy = null
  assert.match(brigadeEndingText(r, 'blue'), /причина в записи не указана/)
  r.winner = null
  assert.equal(brigadeEndingText(r, 'blue'), '')
})

test('recent routine commands cannot hide a brigade strike; raw transfer telemetry is not a replay caption', () => {
  const s = decisiveStrike(), r = s.recording!
  r.events.push({ id: 999999, seconds: 342.7, sector: 6, side: 'red', kind: 'command', actor: 'brigade', label: 'Приказ изменён' },
    { id: 1000000, seconds: 342.7, sector: 6, side: 'red', kind: 'force', actor: 'system', label: 'red:column:76->red:outpost' })
  const presentation = createBrigadeReplayPresentation(r, 'blue')
  assert.match(presentation.captionAt(342.7, 6), /Бригадная артиллерия противника: орудие уничтожено в D20/)
  assert.equal(presentation.captionAt(342, 6), '')
})

test('live impact markers do not reveal enemy misses outside observed fighting', () => {
  const s = decisiveStrike(), event = structuredClone(s.brigadeArtillery!.events[0])
  let rectangles = 0
  const ctx = new Proxy({}, { get: (_target, key) => () => { if (key === 'fillRect') rectangles++ }, set: () => true }) as CanvasRenderingContext2D
  event.cells[0].troopCasualties = 0; event.cells[0].gunDamage = 0
  const point = () => ({ x: 10, y: 10 })
  drawBrigadeImpacts(ctx, [event], event.seconds, point, 10, 10, 'blue')
  assert.equal(rectangles, 0)
  drawBrigadeImpacts(ctx, [event], event.seconds, point, 10, 10, 'red')
  assert.equal(rectangles, 1, 'own strike footprint is available to its commander')
})

test('replay caption and changing sample timestamps have a bounded layout independent of text length', () => {
  // CSS contract only: the managed environment does not provide browser layout QA.
  const css = readFileSync('src/ui/brigadeDebrief.css', 'utf8')
  const caption = css.match(/\.br-replay-command\{([^}]+)\}/)![1]
  for (const property of ['height:40px', 'min-height:40px', 'max-height:40px', 'overflow:auto']) assert.ok(caption.includes(property))
  const time = css.match(/\.br-play-controls \.strength-snapshot\{([^}]+)\}/)![1]
  assert.ok(time.includes('height:1.4em') && time.includes('white-space:nowrap'))
})
