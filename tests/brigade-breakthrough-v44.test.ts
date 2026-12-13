import test from 'node:test'
import assert from 'node:assert/strict'
import { createBrigade, type BrigadeState, type Sector } from '../src/game/brigade/model'
import { attackAction, tickBattalion } from '../src/game/brigade/battalion-ai'
import { initGameState } from '../src/core/mechanics/mechanic1/init'
import { createMatchConfig } from '../src/core/match'
import { deployTroops, isGroundPositionInContact, updateGameState } from '../src/core/mechanics/mechanic1/update'
import { createGameSnapshot, hydrateGameSnapshot, isValidGameSnapshot } from '../src/core/mechanics/mechanic1/snapshot'
import type { Column, GameState, Outpost } from '../src/core/mechanics/mechanic1/game-types'

const goal = { col: 2, row: 6 }
const post = (id:string, side:'blue'|'red', x:number, y:number, troops:number):Outpost => ({
  id, side, x, y, troops, ready:true, connected:true, level:2, range:2, size:2,
  buildTimer:0, buildDuration:0, withdrawalLocked:false,
})

function setup(shape:'line'|'area'='line'):{s:BrigadeState;sec:Sector;g:GameState} {
  const s = createBrigade({count:3,seed:1,difficulty:'exam',officers:'ai'})
  delete s.recording
  const sec = s.sectors[0]
  sec.game = initGameState('blue',{match:createMatchConfig('flat-v1','blue',1)})
  const g = sec.game
  for (const base of [...g.blueBases,...g.redBases]) base.troops = 0
  // Isolate infantry orders and keep the scenario independent of gun targeting.
  g.blueArt.hp = g.redArt.hp = 0
  sec.doctrine = {blue:{reservePercent:25,attackPercent:75}}
  sec.orders.blue.attack = {kind:'attack',shape,from:{col:5,row:14},to:{...goal},percent:75,at:1}
  return {s,sec,g}
}

function step(g:GameState):void {
  updateGameState(g,.05,{baseRegeneration:false,artilleryObjective:false})
}

function until(g:GameState, predicate:()=>boolean, seconds=20):void {
  for (let i=0;i<seconds*20&&!predicate();i++) step(g)
  assert.ok(predicate(),'expected battlefield transition did not occur before the bounded deadline')
}

for (const [enemyTroops,sent,retained] of [[200,25,75],[100,50,50],[25,75,25]] as const) {
  test(`yellow breakthrough sends ${sent}% and retains ${retained}% of an engaged source`,()=>{
    const {sec,g} = setup()
    const source = post('source','blue',5,12,100)
    g.outposts.push(source,post('contact','red',5,11,enemyTroops))
    assert.ok(isGroundPositionInContact(g,source))
    const action = attackAction(sec,'blue',new Set())
    assert.equal(action?.type,'deploy')
    assert.equal(g.columns.length,1)
    assert.equal(g.columns[0].troops,sent)
    assert.equal(source.troops,retained)
    assert.equal(source.withdrawalLocked,true)
    assert.ok(isGroundPositionInContact(g,source),'the covering group must remain in the original fight')
    assert.deepEqual(g.columns[0].assaultMission?.target,goal)
    assert.ok(g.columns[0].disengagingFromContactIds.includes('outpost:contact'))
    for (let i=0;i<10;i++) assert.equal(attackAction(sec,'blue',new Set()),null)
    assert.equal(source.troops,retained,'reconsideration must not repeatedly strip the covering group')
    assert.equal(g.columns.reduce((n,c)=>n+c.troops,0)+source.troops,100)
  })
}

test('a yellow line survives a second encounter, leaves new cover and reaches its original objective at human cadence',()=>{
  const {s,sec,g} = setup()
  const source = post('source','blue',5,14,400)
  g.outposts.push(source,post('first-contact','red',5,13,50))
  g.time = s.time = 3
  const first = tickBattalion(s,0,'blue')
  assert.equal(first[0]?.type,'deploy')
  assert.equal(source.troops,100)
  assert.equal(source.withdrawalLocked,true)
  const firstColumn = g.columns[0]
  assert.equal(firstColumn.troops,300)
  const encounter = firstColumn.path[Math.floor(firstColumn.path.length/2)]
  assert.ok(Math.abs(encounter.col-goal.col)+Math.abs(encounter.row-goal.row)>2)
  // This blocker appears after the route has been committed, exercising actual
  // column -> fighting post -> detached continuation rather than only pathfinding.
  g.outposts.push(post('second-contact','red',encounter.col,encounter.row,1000))
  const commandTimes = [g.time]
  let secondCover:Outpost|undefined
  let continued = false
  for (let i=0;i<800&&!g.outposts.some(p=>p.side==='blue'&&p.x===goal.col&&p.y===goal.row);i++) {
    const bound = g.outposts.find(p=>p.side==='blue'&&p.id!==source.id&&p.assaultMission?.orderAt===1&&isGroundPositionInContact(g,p))
    const before = bound?.troops
    const actions = tickBattalion(s,0,'blue')
    assert.ok(actions.length<=1)
    if (actions.length) commandTimes.push(g.time)
    if (bound&&before&&actions.some(a=>a.type==='deploy'&&a.payload.fromX===bound.x&&a.payload.fromY===bound.y&&a.payload.toX===goal.col&&a.payload.toY===goal.row)) {
      continued = true
      secondCover = bound
      assert.ok(bound.troops>=before*.25-1&&bound.troops<=before*.75+1)
      assert.ok(bound.withdrawalLocked)
      assert.ok(isGroundPositionInContact(g,bound))
      assert.deepEqual(g.columns.at(-1)?.assaultMission?.target,goal)
    }
    step(g)
    s.time = g.time
  }
  assert.ok(continued,'the second encounter must create a continuing contingent')
  assert.ok(secondCover&&secondCover.troops>0,'a covering group must survive behind the continuing group')
  const arrival = g.outposts.find(p=>p.side==='blue'&&p.x===goal.col&&p.y===goal.row)
  assert.ok(arrival,'a created continuation is insufficient: the original objective must actually be reached')
  assert.equal(arrival.assaultMission,undefined,'arrival completes the mission')
  for (let i=1;i<commandTimes.length;i++) assert.ok(commandTimes[i]-commandTimes[i-1]>=.8-1e-8)
})

test('an area assault fights an incidental contact and resumes the original objective only after that contact ends',()=>{
  const {sec,g} = setup('area')
  g.outposts.push(post('source','blue',5,14,100))
  assert.equal(attackAction(sec,'blue',new Set())?.type,'deploy')
  const initial = g.columns[0]
  assert.equal(initial.assaultMission?.mode,'assault')
  const encounter = initial.path[Math.floor(initial.path.length/2)]
  g.outposts.push(post('area-blocker','red',encounter.col,encounter.row,1000))
  until(g,()=>g.outposts.some(p=>p.side==='blue'&&p.assaultMission?.orderAt===1&&isGroundPositionInContact(g,p)))
  const held = g.outposts.find(p=>p.side==='blue'&&p.assaultMission?.orderAt===1)!
  const before = held.troops
  for (let i=0;i<8;i++) assert.equal(attackAction(sec,'blue',new Set()),null)
  assert.equal(held.troops,before,'area assaults must not turn every encounter into a bypass')
  assert.equal(held.withdrawalLocked,false)
  g.outposts = g.outposts.filter(p=>p.id!=='area-blocker')
  assert.equal(attackAction(sec,'blue',new Set())?.type,'deploy')
  assert.deepEqual(g.columns.at(-1)?.assaultMission?.target,goal)
  until(g,()=>g.outposts.some(p=>p.side==='blue'&&p.x===goal.col&&p.y===goal.row))
})

test('a mission merged with unrelated troops recruits only its own surviving cohort',()=>{
  const {sec,g} = setup()
  g.outposts.push(post('unrelated','blue',4,10,80))
  const column:Column = {
    id:'blue:mission-column',side:'blue',x:4,y:11,tx:4,ty:10,troops:20,
    arrived:false,path:[{col:4,row:11},{col:4,row:10}],pathIndex:1,
    terrainExposure:1,connected:true,engagement:null,disengagingFromContactIds:[],
    assaultMission:{mode:'breakthrough',orderAt:1,target:{...goal},troops:20},
  }
  g.columns.push(column)
  sec.assaults = {blue:{at:1,remaining:0,sources:[]}}
  until(g,()=>g.columns.length===0)
  const merged = g.outposts.find(p=>p.id==='unrelated')!
  assert.equal(merged.troops,100)
  assert.equal(merged.assaultMission?.troops,20)
  assert.equal(attackAction(sec,'blue',new Set())?.type,'deploy')
  assert.equal(merged.troops,80)
  assert.equal(merged.assaultMission,undefined)
  assert.equal(g.columns[0].troops,20)
  assert.equal(g.columns[0].assaultMission?.troops,20)
})

test('an ordinary replacement order cancels the departed mission share without duplicating the remaining cohort',()=>{
  const {g} = setup()
  const source = post('mixed','blue',4,11,100)
  source.assaultMission = {mode:'breakthrough',orderAt:1,target:{...goal},troops:80}
  g.outposts.push(source)
  assert.equal(deployTroops(g,4,11,4,14,'blue',75)?.troops,75)
  assert.equal(source.troops,25)
  assert.equal(source.assaultMission?.troops,20)
  assert.equal(g.columns[0].assaultMission,undefined,'the explicit replacement order cancels that departing mission share')
  assert.ok(isValidGameSnapshot(createGameSnapshot(g)))
  assert.equal(g.columns[0].troops+source.troops,100)
})

test('active mission snapshots restore deterministically and reject cohorts larger than their entity',()=>{
  const {sec,g} = setup()
  const source = post('source','blue',5,14,100)
  g.outposts.push(source)
  assert.equal(attackAction(sec,'blue',new Set())?.type,'deploy')
  source.assaultMission = {mode:'assault',orderAt:2,target:{col:7,row:12},troops:10}
  const snapshot = createGameSnapshot(g)
  assert.ok(isValidGameSnapshot(snapshot))
  const restored = initGameState('blue',{match:g.match})
  assert.equal(hydrateGameSnapshot(restored,snapshot,'blue'),true)
  assert.deepEqual(restored.columns[0].assaultMission,g.columns[0].assaultMission)
  assert.deepEqual(restored.outposts[0].assaultMission,g.outposts[0].assaultMission)
  for (let i=0;i<100;i++) {step(g);step(restored)}
  assert.deepEqual(createGameSnapshot(restored),createGameSnapshot(g))
  const invalid = structuredClone(snapshot)
  invalid.columns[0].assaultMission!.troops = invalid.columns[0].troops+1
  assert.equal(isValidGameSnapshot(invalid),false)
  assert.equal(hydrateGameSnapshot(restored,invalid,'blue'),false)
})
