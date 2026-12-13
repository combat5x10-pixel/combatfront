import {test} from 'node:test'
import assert from 'node:assert/strict'
import {FREE_MAPS,FREE_MISSIONS,freeMap,freeMission} from '../src/core/accessPolicy'
import {MAP_CATALOG} from '../src/core/maps/catalog'
import {MISSION_IDS} from '../src/game/campaign/catalog'
import {tournamentFixtures} from '../src/game/academy/benchmarks'
import {createPlayerChampionship,playerGameState,stepAcademyPlayer} from '../src/game/academy/player-runtime'
import {enemyDefaults} from '../src/core/enemy-ai'

test('all existing maps and ten missions stay free; new identifiers require Premium by default',()=>{
  assert.equal(FREE_MAPS.length,5)
  assert.equal(FREE_MISSIONS.length,10)
  assert.ok(MAP_CATALOG.every(map=>freeMap(map.id)))
  assert.ok(MISSION_IDS.every(id=>freeMission(id)))
  assert.equal(freeMission('11'),false)
  assert.equal(freeMap('future-map-v1'),false)
})

test('championship fixtures and a resumed player match on the retired map remain free',()=>{
  const fixtures=tournamentFixtures(1592478308,4)
  assert.ok(fixtures.every(f=>freeMap(f.mapId)))
  const fixture=fixtures[11]
  assert.equal(fixture.mapId,'highlands-v1')
  assert.equal(fixture.blue,'enemy:8')
  assert.equal(fixture.red,'player')
  const run=createPlayerChampionship('saved-player-match','existing-season',fixture,enemyDefaults('exam'),100)
  stepAcademyPlayer(run)
  const saved=JSON.parse(JSON.stringify(run)),field=playerGameState(saved)
  assert.equal(field.tick,1)
  assert.equal(field.match.mapId,'highlands-v1')
  assert.equal(freeMap(field.match.mapId),true)
  assert.equal(saved.id,run.id)
  assert.equal(freeMap('future-map-v1'),false)
})
