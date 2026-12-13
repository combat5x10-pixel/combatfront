/** Local transfer experiment. Both brigade commanders, all 18 battalions,
 * artillery, convoys, fog, recording, and natural termination use the game
 * entry points. The observation ceiling never supplies a match result. */
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {createBrigade,tickBrigade} from '../../src/game/brigade/model'
import {emptyBriefing} from '../../src/game/brigade/briefing'
import {ACADEMY_RULES} from '../../src/game/academy/domain'
import {validateTactic,type TacticalMemory} from '../../src/game/tactics/domain'
import type {Side} from '../../src/core/types'

const [fixturePath, variant, outputPath] = process.argv.slice(2)
assert.ok(fixturePath && outputPath && ['before', 'after'].includes(variant), 'Usage: compare <fixture.json> before|after <result.json>')
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'))
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const seed = fixture.seed
const tickLimit = fixture.tickLimit
assert.ok(Number.isSafeInteger(seed) && Number.isInteger(tickLimit) && tickLimit >= 1 && tickLimit <= 24000)
const index = 7
const commander = 'friendly:7'
const sourcePlan = validateTactic(fixture.proposal)
const existingPlan = validateTactic(fixture.baseline)
assert.equal(sourcePlan.commander, commander)
assert.equal(existingPlan.commander, commander)
assert.equal(sourcePlan.mode, 'battalion')
assert.equal(existingPlan.mode, 'brigade')
// These two candidate versions differ only by mode and id. Frozen control
// scripts retain the full original proposal; ownership is never written live.
const transferred = validateTactic({...sourcePlan, id: fixture.brigadeCandidateId, mode: 'brigade'})
const plan = variant === 'before' ? existingPlan : transferred
Date.now = () => 1793664000000
globalThis.fetch = async () => { throw new Error('Network disabled for local comparison') }

function play(side: Side) {
  const briefing = emptyBriefing()
  briefing.personal[String(index)] = {...fixture.tuning}
  briefing.academy = {trainingAuthority:'all', rulesVersion:ACADEMY_RULES, selected:commander, profiles:{}, tacticalPlans:[plan]}
  const opponent: Side = side === 'blue' ? 'red' : 'blue'
  const state = createBrigade({count:9,seed,difficulty:'exam',officers:'ai',briefings:{[side]:briefing,[opponent]:emptyBriefing()}})
  const humans = new Set<string>()
  const ai: Side[] = ['blue','red']
  const start = state.sectors.map(sector => ({map:sector.game.match.mapId, seed:sector.game.match.seed,
    bases:[sector.game.blueBases,sector.game.redBases].map(bases => bases.map(base => [base.x,base.y,base.troops])),
    guns:[sector.game.blueArt,sector.game.redArt].map(gun => [gun.x,gun.y,gun.hp])}))
  // The same input always produces the same simulation. Keep only compact
  // direct decision evidence here; the engine builds the ordinary full tape.
  for(let i=0;i<tickLimit && !state.winner;i++) tickBrigade(state,.05,humans,ai)
  assert.equal(state.sectors.length,9)
  const recording = state.recording!
  const orders = recording.events.filter(e => e.sector === index && e.kind === 'command' && e.actor === 'battalion' && e.side === side)
    .map(({id,seconds,action,from,to,percent}) => ({id,seconds,action,from,to,percent}))
  const bot = (state.sectors[index] as any).bots[side]
  const trace: TacticalMemory|undefined = bot.tactics
  assert.deepEqual(bot.tuning.tacticalPlans?.map((p:any) => p.id),[plan.id])
  for(const [key,value] of Object.entries({...fixture.tuning,...plan.settings})) assert.equal(bot.tuning[key],value,`frozen tuning ${key}`)
  const tacticalOrders = trace?.events.filter(e=>e.status==='ordered') ?? []
  const ready = trace?.events.filter(e=>e.status==='reached') ?? []
  const allSectorsRecorded = recording.mapIds.length === 9 && recording.frames.at(-1)?.packedForces.length === 9
  assert.ok(allSectorsRecorded)
  return {side, seed, sector:index+1, tick:state.tick, seconds:Math.round(state.time*100)/100,
    terminal:state.winner!==null,winner:state.winner,lostDistricts:state.lostSectors.map(i=>i+1),
    initialDeploymentHash:hash(start), mapIds:recording.mapIds, engineRules:ACADEMY_RULES,
    planId:plan.id,mode:plan.mode,version:plan.version,planHash:hash(plan),
    ownGunHp:state.sectors[index].game[side==='blue'?'blueArt':'redArt'].hp,
    ownSectorLosses:state.sectors[index].game.stats.casualties[side],
    ownFrontLosses:state.sectors.reduce((n,s)=>n+s.game.stats.casualties[side],0),
    brigadeCommands:recording.events.filter(e=>e.actor==='brigade' && e.kind==='command').length,
    recordedFrames:recording.frames.length,allSectorsRecorded,orderCount:orders.length,
    orderHash:hash(orders.map(({id,...order})=>order)),firstOrders:orders.slice(0,8),
    trace:{dropped:trace?.dropped??0,orderedInRetainedTrace:tacticalOrders.length,reachedInRetainedTrace:ready.length,
      firstBranchOrders:tacticalOrders.slice(0,3).map(e=>({seconds:e.seconds,branch:e.branch,target:e.target,action:e.action}))}}
}
const sides = (['blue','red'] as const).map(side => {
  console.error(`Full front: ${variant}, ${side}`)
  return play(side)
})
writeFileSync(outputPath,JSON.stringify({scope:'brigade_full_front',variant,fixtureHash:hash(fixture),
  sourcePlanId:sourcePlan.id,sourceBranchHash:hash(sourcePlan.branches),assignedBranchHash:hash(plan.branches),sides},null,2)+'\n')
