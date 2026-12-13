import {buildServiceCase} from '../shared/service-investigations.mjs'
import {respondToCommanderInquiry} from '../shared/commander-inquiry.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrigade } from '../src/game/brigade/model'
import { buildBrigadeDebrief, ensureBrigadeRecording, recordBrigadeCommand, recordBrigadeStep, recordBattalionActions, recordBattalionArtilleryDecision } from '../src/game/brigade/debrief'
import { detectBrigadeServiceReviewSubjects } from '../src/game/brigade/service-review-subjects'
import { serviceReviewSubjects } from '../shared/service-investigations.mjs'

function battle(options: { warning?: number; shell?: boolean; movement?: boolean; casualties?: boolean; response?: boolean; trace?: boolean } = {}) {
  const s = createBrigade({ count: 3, seed: 42, difficulty: 'basic', officers: 'ai' })
  delete s.recording
  const r = ensureBrigadeRecording(s)
  for (let t = 1; t <= 20; t++) {
    s.time = t
    if (t === (options.warning ?? 2)) s.sectors[0].signals!.blue = 'critical'
    if (options.shell) s.sectors[0].game.blueArt.hp = t < 3 ? 9 : t < 10 ? 5 : t < 20 ? 2 : 0
    if (options.trace && t === 10) recordBattalionArtilleryDecision(s,0,'blue',{seconds:t,decision:'blocked',reason:'redeploying',hp:2,suppressed:false,moving:false,redeploySeconds:2})
    if (options.movement && t === 6) {
      recordBattalionActions(s, 0, 'blue', [{ type: 'art_move', payload: { toX: 3, toY: 19 } }])
      s.sectors[0].game.blueArt.x = 3
      s.sectors[0].game.blueArt.moving = true
    }
    if (options.response && t === 5) {
      recordBrigadeCommand(s, { side: 'blue', sector: -1 }, { type: 'order', sector: 0, kind: 'defend', from: { col: 3, row: 18 }, to: { col: 3, row: 17 }, percent: 100 })
      recordBattalionActions(s, 0, 'blue', [{ type: 'deploy', payload: { fromX: 3, fromY: 18, toX: 3, toY: 17, percentage: 100 } }])
    }
    if (options.casualties) s.sectors[0].game.stats.casualties.blue = t <= 2 ? 0 : (t - 2) * 4
    if (t === 20) {
      const sector = options.casualties ? 1 : 0
      s.sectors[sector].game.blueArt.hp = 0
      s.sectors[sector].game.blueArt.neutralizedBy = options.shell ? 'shell' : 'capture'
      s.winner = 'red'; s.lostSectors = [sector]
    }
    recordBrigadeStep(s)
  }
  return r
}

test('brigade report exposes concrete automatic review subjects with valid own-side evidence', () => {
  const r = battle(), report = buildBrigadeDebrief(r, 'blue')
  assert.equal(report.reviewSubjectsRevision, 2)
  assert.equal(report.reviewSubjects?.length, 1)
  const subject = report.reviewSubjects![0]
  assert.equal(subject.kind, 'command_response')
  assert.match(subject.title, /РО-04/)
  assert.deepEqual([subject.startSeconds, subject.endSeconds], [2, 20])
  assert.match(subject.consequence, /захвачена/)
  assert.ok(subject.evidence.some(e => e.kind === 'recorded_rear_reserve'))
  assert.match(subject.opportunity, /осуществимость не предполагается/)
  assert.equal(serviceReviewSubjects({ ...report, id: r.archiveId, count: r.config.count }).length, 1)
  assert.deepEqual(buildBrigadeDebrief(r, 'red').reviewSubjects, [])
})

test('accepted brigade response and AI actions stay distinct, even when defence subsequently fails', () => {
  const [subject] = detectBrigadeServiceReviewSubjects(battle({ response: true }), 'blue')
  assert.match(subject.action, /распоряжений комбрига: 1; команд комбата: 1/)
  assert.match(subject.evidence.find(e => e.kind === 'recorded_command_response')!.description, /Приказы до сигнала/)
  assert.doesNotMatch(JSON.stringify(subject), /приказ не поступил|виновен|бездействовал|потерю можно было предотвратить/)
})

test('repeated observed gun damage opens a question without assuming a feasible escape or blaming the player for AI commands', () => {
  const r = battle({ shell: true, movement: true }), report = buildBrigadeDebrief(r, 'blue')
  assert.equal(report.reviewSubjects!.length, 1, 'one episode per district, not two checks for the same gun')
  const subject = report.reviewSubjects![0]
  assert.equal(subject.kind, 'artillery_loss')
  assert.deepEqual([subject.startSeconds, subject.endSeconds], [3, 20])
  assert.match(subject.evidence[0].description, /0:03 — 5; 0:10 — 2; 0:20 — 0/)
  assert.match(subject.evidence[1].description, /приказов смены позиции: 1/)
  assert.match(subject.evidence[1].description, /не является эпизодом доказанного бездействия/)
  assert.match(subject.opportunity, /не доказывает, что потерю можно было предотвратить/)
  assert.equal(serviceReviewSubjects({ ...report, id: r.archiveId, count: r.config.count }).length, 1)
})

test('large actual casualties after a critical signal create a bounded response question without attributing casualties to one command', () => {
  const r = battle({ casualties: true }), [subject] = detectBrigadeServiceReviewSubjects(r, 'blue')
  assert.equal(subject.kind, 'command_response')
  assert.match(subject.consequence, /72 ед/)
  assert.match(subject.evidence.find(e => e.kind === 'casualty_change')!.description, /не приписываются автоматически/)
  assert.equal(serviceReviewSubjects({ id: r.archiveId, count: r.config.count, reviewSubjectsRevision: 2, reviewSubjects: [subject] }).length, 1)
})

test('defeat, short warnings, missing telemetry, recovered warnings and truncated recordings do not create a response case', () => {
  const baseline = battle()
  for (const mutate of [
    r => { r.events = r.events.filter(e => e.kind !== 'signal') },
    r => { r.frames = r.frames.filter(f => f.seconds < 8 || f.seconds > 12) },
    r => { r.droppedCommands = 1 },
    r => { r.droppedEvents = 1 },
    r => { r.droppedFrames = 1 },
    r => { r.winner = null },
    r => { r.events = r.events.filter(e => e.kind !== 'artillery') },
    r => { r.frames.forEach(f => { f.guns[0] = [] }) },
    r => { r.events.push({ id: 99, seconds: 4, sector: 0, side: 'blue', kind: 'signal', actor: 'battalion', action: 'normal', label: 'Сигнал снят' }); r.events.sort((a, b) => a.seconds - b.seconds) },
  ] satisfies Array<(r: ReturnType<typeof battle>) => void>) {
    const r = structuredClone(baseline); mutate(r)
    assert.deepEqual(detectBrigadeServiceReviewSubjects(r, 'blue'), [])
  }
  assert.deepEqual(detectBrigadeServiceReviewSubjects(battle({ warning: 18 }), 'blue'), [])
})

test('one-hit artillery destruction without prior warning is not a fabricated repeated-observation case', () => {
  const r = battle({ warning: 18 })
  r.sectors.blue[0].neutralizedBy = 'shell'
  assert.deepEqual(detectBrigadeServiceReviewSubjects(r, 'blue'), [])
})


test('recorded decision-time artillery constraint survives report validation and answers VSP question',async()=>{
 const r=battle({shell:true,trace:true}),report=buildBrigadeDebrief(r,'blue')
 const parsed=serviceReviewSubjects({...report,id:r.archiveId,count:r.config.count,side:'blue'})
 const trace=parsed[0].evidence.find(e=>e.controllerDecision)!
 assert.equal(trace.controllerDecision!.reason,'redeploying')
 assert.equal(trace.controllerDecision!.redeploySeconds,2)
 const item=buildServiceCase({...report,id:r.archiveId,count:r.config.count,side:'blue'},{id:'brigade:trace:case',now:1000,mode:'brigade'})
 const reply=await respondToCommanderInquiry({request:item.commanderInquiry!,serviceCase:item,now:1001})
 assert.equal(reply.answers.find(a=>a.questionId==='decision')!.status,'recorded')
 assert.match(reply.answers.find(a=>a.questionId==='decision')!.text,/разворачивается/)
 assert.match(reply.answers.find(a=>a.questionId==='constraints')!.text,/развёртывание — 2 с/)
 assert.ok(reply.answers.find(a=>a.questionId==='constraints')!.evidenceIds.includes(trace.id))
 assert.doesNotMatch(JSON.stringify(report.events??[]),/artillery-decision/,'internal controller trace stays out of short player event list')
})
