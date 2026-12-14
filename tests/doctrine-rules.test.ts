import test from 'node:test'
import assert from 'node:assert/strict'
import {createBotCtx,createDefenseBotCtx,updateBot,type BotCtx} from '../src/core/mechanics/mechanic1/bot'
import {DOCTRINES,DOCTRINE_PROFILES,DOCTRINE_RULES,advanceDoctrine,chooseDoctrine,createDoctrineMemory,doctrineOrderHook,doctrineOrders,raidConditions,validAiIntent,type DoctrineContext,type DoctrineMemory} from '../src/core/mechanics/mechanic1/doctrine'
import {admitOrder,beginTempoDecision,restoreTempoMemory} from '../src/core/mechanics/mechanic1/tempo'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,isGroundPositionInContact} from '../src/core/mechanics/mechanic1/update'
import {normalizeReplayRecording} from '../src/game/runtimeValidation'
import {captureReplayFrame} from '../src/game/replayFrame'
import {currentContacts} from '../src/core/mechanics/mechanic1/terrain-experiment'
import type {GameState,Outpost} from '../src/core/mechanics/mechanic1/game-types'
import type {PlayerAction,Side} from '../src/core/types'

const battle=(seed=4242,map:'flat-v1'|'valley-v1'='flat-v1')=>initGameState('blue',{match:{...createMatchConfig(map,'blue',seed),battleLimits:1}})
const post=(side:Side,id:string,x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,level:1,range:1,size:1,ready:true,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
const context=(g:GameState,over:Partial<DoctrineContext>={}):DoctrineContext=>({state:g,side:'red',difficulty:'exam',enemies:[],sightings:[],race:false,reservesLeft:300,...over})
const doctrineBot=(id?:string)=>createBotCtx('exam',{defenseRules:2,finaleRules:1,tempoRules:1,doctrineRules:1,...(id?{doctrineId:id}:{})})
function play(g:GameState,bots:Record<Side,BotCtx>,seconds:number,from=0){
  const log:string[]=[]
  for(let i=from;i<Math.round(seconds/.05)&&g.phase==='playing';i++){
    updateGameState(g,.05)
    for(const side of ['blue','red'] as const)for(const a of updateBot(g,bots[side],{side}))log.push(`${g.tick}:${side}:${JSON.stringify(a)}`)
  }
  return log
}

test('new training controllers carry doctrineRules:1; saved and opted-out controllers do not',()=>{
  const fresh=createDefenseBotCtx('exam')
  assert.deepEqual([fresh.defenseRules,fresh.finaleRules,fresh.tempoRules,fresh.doctrineRules],[2,1,1,DOCTRINE_RULES])
  // A saved controller restores its own revision; one saved without the marker stays without it.
  assert.equal(createDefenseBotCtx('exam',{defenseRules:2,finaleRules:1,tempoRules:1}).doctrineRules,undefined)
  const memory=createDoctrineMemory('active-defense','red',0)
  assert.equal(createBotCtx('exam',{defenseRules:2,doctrine:memory}).doctrine,undefined,'a stray memory without the marker is not adopted')
  const restored=createBotCtx('exam',JSON.parse(JSON.stringify({doctrineRules:1,doctrineId:'deceptive',doctrine:memory})))
  assert.equal(restored.doctrineId,'deceptive');assert.deepEqual(restored.doctrine,memory)
  assert.equal(createBotCtx('exam',{doctrineRules:1,doctrineId:'blitz'}).doctrineId,undefined,'unknown doctrines are ignored')
})

test('doctrine choice: explicit per commander, otherwise deterministic by seed and seat',()=>{
  for(const seed of [1,2,3,101,7920])for(const side of ['blue','red'] as const)assert.equal(chooseDoctrine(seed,side),chooseDoctrine(seed,side))
  const seen=new Set<string>();for(let seed=1;seed<200;seed++)seen.add(chooseDoctrine(seed,'red'))
  assert.deepEqual([...seen].sort(),[...DOCTRINES].sort(),'every doctrine occurs')
  const g=battle(4242),bot=doctrineBot('offensive'),other=doctrineBot()
  play(g,{red:bot,blue:other},2)
  assert.equal(bot.doctrine?.id,'offensive');assert.equal(other.doctrine?.id,chooseDoctrine(4242,'blue'))
})

test('phase transitions: start ends on screens or contact (or its limit), finale on a favourable ratio, back on collapse',()=>{
  const g=battle(),m=createDoctrineMemory('defense-in-depth','red',0),p=DOCTRINE_PROFILES['defense-in-depth']
  g.time=p.startMin-1;advanceDoctrine(m,context(g));assert.equal(m.phase,'start')
  g.outposts.push(post('red','screen-l',1,6,5),post('red','screen-r',8,6,5))
  advanceDoctrine(m,context(g));assert.equal(m.phase,'start','not before the minimum start time')
  g.time=p.startMin+1;advanceDoctrine(m,context(g));assert.equal(m.phase,'engagement','two standing screens end the start')
  assert.ok(m.assembly,'a concealed assembly area is chosen in the focus sector')
  const engagement=m.intent.phases.at(-1)!;assert.equal(engagement.phase,'engagement');assert.ok(engagement.focus)
  // Without screens or contact the start still ends at its limit.
  const late=createDoctrineMemory('defense-in-depth','red',0);g.outposts=[];g.time=p.startMax+1;advanceDoctrine(late,context(g));assert.equal(late.phase,'engagement')
  // Engagement → finale: only after the earliest finale time and with the ratio at the focus.
  const strikeCol=[1,4,8][m.sector]
  g.outposts=[post('red','strike',strikeCol,6,p.minStrike+5)]
  // (The focus sector is held fixed here: its own re-evaluation is a separate rule.)
  g.time=p.earliestFinale-5;m.sectorSince=g.time;advanceDoctrine(m,context(g));assert.equal(m.phase,'engagement','too early')
  g.time=p.earliestFinale+1;m.sectorSince=g.time
  const strong=[{id:'enemy',x:strikeCol,y:12,troops:p.minStrike}]
  advanceDoctrine(m,context(g,{enemies:strong}));assert.equal(m.phase,'engagement','ratio below the doctrine threshold')
  advanceDoctrine(m,context(g));assert.equal(m.phase,'finale')
  const entered=m.since,sector=m.sector
  // Hysteresis: the finale holds for its minimum time even if the group is lost at once.
  g.outposts=[];g.time=entered+5;advanceDoctrine(m,context(g));assert.equal(m.phase,'finale')
  g.time=entered+25;advanceDoctrine(m,context(g));assert.equal(m.phase,'engagement','a collapsed strike returns to accumulation')
  assert.notEqual(m.sector,sector,'with a new focus sector')
  assert.deepEqual(m.intent.phases.map(x=>x.phase),['start','engagement','finale','engagement'])
  assert.ok(m.intent.phases.every((x,i,a)=>i===0||x.t>=a[i-1].t))
})

test('the gun race pressing the enemy gun is a finale; a defensive race is not',()=>{
  const g=battle();g.time=100
  const m=createDoctrineMemory('defense-in-depth','red',0);m.phase='engagement';m.since=60
  advanceDoctrine(m,context(g,{race:false}));assert.equal(m.phase,'engagement')
  advanceDoctrine(m,context(g,{race:true,enemyGun:{x:8,y:19}}));assert.equal(m.phase,'finale')
  assert.deepEqual(m.intent.phases.at(-1)!.focus,{col:8,row:19},'the focus is the enemy gun')
})

test('no trickle: small packets fed into a fight and splinters of the main effort are vetoed',()=>{
  const g=battle();g.time=100
  const m=createDoctrineMemory('active-defense','red',0);m.phase='engagement';m.assembly={x:4,y:5}
  const hook=doctrineOrderHook(m,'red',false)
  const deploy=(from:{x:number;y:number},to:{x:number;y:number},count:number,merge=false)=>({type:'deploy' as const,side:'red' as const,from,to,count,merge})
  assert.ok(hook(deploy({x:3,y:7},{x:3,y:9},6),.4,g,'routine')>0,'a small scout may cross midfield (concealed groups find the gun)')
  g.outposts.push(post('red','line',2,8,15),post('blue','attacker',2,9,20))
  assert.equal(hook(deploy({x:2,y:5},{x:2,y:8},6,true),.4,g,'routine'),0,'six troops fed into a group in contact')
  assert.ok(hook(deploy({x:3,y:5},{x:3,y:7},6),.4,g,'routine')>0,'a small post may still take up a position in our half')
  assert.ok(hook(deploy({x:3,y:7},{x:3,y:9},12),.4,g,'routine')>0,'a whole group may move')
  assert.ok(hook(deploy({x:3,y:8},{x:3,y:5},6,true),.4,g,'routine')>0,'regrouping to the rear is not trickle')
  assert.ok(hook(deploy({x:2,y:3},{x:4,y:5},6,true),.4,g,'routine')>0,'joining the strike group in its assembly area is the plan')
  assert.ok(hook(deploy({x:3,y:6},{x:3,y:8},4),.9,g,'threat')>0,'interception of a raid keeps its authority')
  assert.ok(hook(deploy({x:3,y:6},{x:3,y:8},4),.8,g,'doctrine')>=.8,'plan orders outrank reactive filler')
  g.outposts.push(post('red','strike',6,11,40))
  assert.equal(hook(deploy({x:6,y:11},{x:6,y:5},6),.4,g,'perimeter'),0,'the main effort is not split into screens')
  // Before the engagement no routine march crosses midfield (defence against the blitz first).
  m.phase='start';assert.equal(hook(deploy({x:3,y:6},{x:3,y:10},20),.4,g,'routine'),0)
  // A vetoed order is declined even with the whole budget available; it costs nothing.
  const decision=beginTempoDecision(restoreTempoMemory(undefined),8,g.time,hook)
  decision.stage='routine'
  assert.equal(admitOrder(g,decision,deploy({x:2,y:5},{x:2,y:8},6,true)),false)
  assert.deepEqual([decision.declined,decision.accepted],[1,0])
})

test('battle: the doctrine controller feeds fewer small packets into forward groups than the budget-only controller',()=>{
  // Concentration in the assembly area is the plan (П6), screens and recon are
  // small by design (exempt in the ТЗ); everything else is trickle.
  const smallForward=(withDoctrine:boolean)=>{
    const g=battle(4242),bots={red:withDoctrine?doctrineBot('defense-in-depth'):createBotCtx('exam',{defenseRules:2,finaleRules:1,tempoRules:1}),blue:createBotCtx('exam',{defenseRules:2,finaleRules:1,tempoRules:1})}
    let count=0
    for(let i=0;i<Math.round(180/.05)&&g.phase==='playing';i++){
      updateGameState(g,.05)
      const before=new Map([...g.redBases,...g.outposts.filter(p=>p.side==='red')].map(p=>[`${p.x},${p.y}`,p.troops]))
      const forward=new Set(g.outposts.filter(p=>p.side==='red'&&p.troops>0&&(isGroundPositionInContact(g,p)||p.y>=6)).map(p=>`${p.x},${p.y}`))
      for(const side of ['blue','red'] as const)for(const a of updateBot(g,bots[side],{side})){
        if(side!=='red'||a.type!=='deploy')continue
        const moved=Math.floor((before.get(`${a.payload.fromX},${a.payload.fromY}`)??0)*a.payload.percentage/100)
        if(moved>0&&moved<DOCTRINE_PROFILES['defense-in-depth'].minGroup&&a.payload.toY>a.payload.fromY&&forward.has(`${a.payload.toX},${a.payload.toY}`)&&!(bots.red.doctrine?.assembly?.x===a.payload.toX&&bots.red.doctrine?.assembly?.y===a.payload.toY)&&!/^Доктрина: (охранение|разведка)/.test(bots.red.decision?.reason??''))count++
      }
    }
    return count
  }
  const doctrine=smallForward(true),budget=smallForward(false)
  assert.ok(doctrine<budget,`doctrine ${doctrine} vs budget-only ${budget}`)
})

test('reserve is committed whole and only on a trigger: penetration, exploitable success or a threatened gun',()=>{
  const g=battle();g.time=120;for(const b of [...g.redBases,...g.blueBases])b.troops=8
  // Gun on the far flank: the penetration below is not a gun race (finaleRules keeps that).
  g.redArt.x=9;g.redArt.y=0
  const m=createDoctrineMemory('active-defense','red',0);m.phase='engagement';m.since=60;m.assembly={x:4,y:5}
  g.outposts.push(post('red','strike',4,5,30))
  const reserve=(sightings:DoctrineContext['sightings'])=>doctrineOrders(m,context(g,{enemies:sightings,sightings})).filter(o=>o.kind==='reserve')
  assert.deepEqual(reserve([]),[],'no trigger, no commitment')
  assert.deepEqual(reserve([{id:'far',x:4,y:13,troops:10}]),[],'a distant enemy is not a trigger')
  const penetration=reserve([{id:'deep',x:2,y:2,troops:12}])
  assert.equal(penetration.length,1);assert.equal(penetration[0].trigger,'penetration');assert.equal(penetration[0].count,Infinity,'the whole group in one move')
  assert.equal(reserve([{id:'weak',x:5,y:8,troops:6}])[0]?.trigger,'exploit')
  assert.equal(reserve([{id:'raid',x:Math.round(g.redArt.x)+1,y:1,troops:10}])[0]?.trigger,'gun')
  // Executed through the controller: the commitment and its trigger enter the intent.
  const bot=doctrineBot('active-defense');bot.doctrine=m
  g.outposts.push(post('blue','deep',1,2,12))
  let orders:PlayerAction[]=[]
  for(let i=0;i<60&&!m.intent.reserve?.length;i++){updateGameState(g,.05);orders=orders.concat(updateBot(g,bot,{side:'red'}))}
  const committed=m.intent.reserve?.[0]
  assert.ok(committed,'the reserve was committed');assert.equal(committed.trigger,'penetration')
  const order=orders.find(o=>o.type==='deploy'&&o.payload.fromX===4&&o.payload.fromY===5)
  assert.ok(order&&order.type==='deploy'&&order.payload.percentage===100,JSON.stringify(orders))
  // A committed reserve is not re-committed before its cooldown.
  assert.deepEqual(reserve([{id:'deep2',x:6,y:2,troops:12}]).length,0)
})

test('raid on the enemy gun waits until every known rescuer is pinned; the rescuer is fixed first',()=>{
  const g=battle();g.time=400;for(const b of [...g.redBases,...g.blueBases])b.troops=0
  g.battleBudget!.used={blue:300,red:300}
  const m=createDoctrineMemory('offensive','red',0);m.phase='finale';m.since=380;m.sector=1
  g.outposts=[post('red','lead',4,15,40),post('red','fixer',7,15,18),post('blue','rescuer',6,18,25)]
  const gun={x:4,y:19},rescuer={id:'rescuer',x:6,y:18,troops:25}
  const ctx=context(g,{enemyGun:gun,enemies:[rescuer],sightings:[rescuer],reservesLeft:0})
  const raid=raidConditions(ctx,{id:'lead',x:4,y:15,troops:40})
  assert.equal(raid.ready,false);assert.deepEqual(raid.unpinned.map(e=>e.id),['rescuer'])
  const first=doctrineOrders(m,ctx)
  assert.equal(first[0]?.kind,'fix');assert.equal(first[0].from,'fixer');assert.deepEqual(first[0].to,{x:6,y:18})
  assert.ok(!first.some(o=>o.kind==='raid'),'no raid while the rescuer is free')
  // The fixer reaches contact: the rescuer is pinned and the raid goes.
  g.outposts[1]={...g.outposts[1],x:7,y:17}
  assert.equal(raidConditions(ctx,{id:'lead',x:4,y:15,troops:40}).ready,true)
  const second=doctrineOrders(m,ctx)
  assert.equal(second[0]?.kind,'raid');assert.equal(second[0].from,'lead');assert.deepEqual(second[0].to,gun)
})

test('intent is recorded for reviews: doctrine and phase transitions in a versioned field',()=>{
  const g=battle(101),bots={red:createDefenseBotCtx('exam'),blue:createDefenseBotCtx('exam')}
  play(g,bots,120)
  const intent=bots.red.doctrine!.intent
  assert.equal(intent.revision,1);assert.equal(intent.side,'red');assert.equal(intent.doctrine,chooseDoctrine(101,'red'))
  assert.equal(intent.phases[0].phase,'start');assert.ok(intent.phases[0].t<=1)
  assert.ok(intent.phases.some(p=>p.phase==='engagement'&&p.focus),'the engagement names its main-effort cell')
  assert.ok(validAiIntent(JSON.parse(JSON.stringify(intent))),'the intent survives JSON')
  // ReplayRecording.aiIntent is a per-side map; loading keeps valid entries and drops the rest.
  const base={revision:2,authoritative:true,mapId:g.match.mapId,tickMs:50,durationSeconds:Math.ceil(g.time)+1,blueNickname:'B',redNickname:'R',frames:[captureReplayFrame(g,false)]}
  const loaded=normalizeReplayRecording(JSON.parse(JSON.stringify({...base,aiIntent:{red:intent,blue:{...intent,doctrine:'blitz'}}})))!
  assert.deepEqual(loaded.aiIntent,{red:JSON.parse(JSON.stringify(intent))})
  assert.equal(normalizeReplayRecording(JSON.parse(JSON.stringify(base)))!.aiIntent,undefined)
  for(const broken of [{...intent,revision:2},{...intent,doctrine:'blitz'},{...intent,phases:[]},{...intent,phases:[{t:1,phase:'attack'}]},{...intent,reserve:[{t:1,trigger:'whim',cell:{col:1,row:1}}]}])
    assert.equal(validAiIntent(broken),false,JSON.stringify(broken).slice(0,80))
  assert.equal(bots.red.doctrine!.intent.side==='red'&&createBotCtx('exam',{defenseRules:2,finaleRules:1,tempoRules:1}).doctrine,undefined,'controllers without the marker record no intent')
})

test('determinism: identical battles give identical orders and intent; save and restore continue identically',()=>{
  const run=()=>{const g=battle(777,'valley-v1'),bots={red:createDefenseBotCtx('exam'),blue:createDefenseBotCtx('exam')};return {log:play(g,bots,120),intent:[bots.red.doctrine!.intent,bots.blue.doctrine!.intent]}}
  const a=run(),b=run()
  assert.deepEqual(a.log,b.log);assert.deepEqual(a.intent,b.intent)
  const g1=battle(778),g2=battle(778)
  let bots1={red:createDefenseBotCtx('exam'),blue:createDefenseBotCtx('exam')},bots2={red:createDefenseBotCtx('exam'),blue:createDefenseBotCtx('exam')}
  const out1:string[]=[],out2:string[]=[]
  for(let i=0;i<2000&&g1.phase==='playing';i++){
    if(i===1000)bots2={red:createDefenseBotCtx('exam',JSON.parse(JSON.stringify(bots2.red))),blue:createDefenseBotCtx('exam',JSON.parse(JSON.stringify(bots2.blue)))}
    updateGameState(g1,.05);updateGameState(g2,.05)
    for(const side of ['blue','red'] as const){out1.push(JSON.stringify(updateBot(g1,bots1[side],{side})));out2.push(JSON.stringify(updateBot(g2,bots2[side],{side})))}
  }
  assert.deepEqual(out2,out1);assert.deepEqual(bots2.red.doctrine,bots1.red.doctrine)
})

test('fog of war: a hidden enemy group changes neither the plan nor the orders',()=>{
  const make=(hidden:boolean)=>{
    const g=battle(4242);g.time=150;g.tick=3000;g.gameTime=g.time
    g.outposts=[post('red','left',1,6,20),post('red','strike',4,5,30)]
    if(hidden)g.outposts.push(post('blue','unseen',8,15,40))
    return g
  }
  const a=make(false),b=make(true)
  assert.ok(!currentContacts(b,'red').some(c=>c.key==='unseen'),'precondition: outside red observation')
  const m:DoctrineMemory={...createDoctrineMemory('active-defense','red',0),phase:'engagement',since:100,sectorSince:140,assembly:{x:4,y:5}}
  const botA=doctrineBot('active-defense'),botB=doctrineBot('active-defense');botA.doctrine=structuredClone(m);botB.doctrine=structuredClone(m)
  for(let i=0;i<40;i++){updateGameState(a,.05);updateGameState(b,.05);assert.deepEqual(updateBot(b,botB,{side:'red'}),updateBot(a,botA,{side:'red'}))}
  assert.deepEqual(botB.doctrine,botA.doctrine)
})
