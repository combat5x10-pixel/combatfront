import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync,readdirSync } from 'node:fs'
import { createBrigade, initialReserve, reinforceBase, applyBrigadeCommand, tickBrigade, collectedReserves, type BrigadeState } from '../src/game/brigade/model'
import { logisticsActionForBattalion } from '../src/game/brigade/logistics'
import { brigadeRoadOptions } from '../src/game/brigade/road-logistics'
import { handleBrigadeRequest, validBrigadeSnapshot, validBrigadeCommand } from '../server/brigade.mjs'
import type { Outpost } from '../src/core/mechanics/mechanic1/game-types'
import { updateGameState } from '../src/core/mechanics/mechanic1/update'
const config={count:3 as const,seed:5,difficulty:'basic' as const,officers:'people' as const}
const blue={side:'blue' as const,sector:-1}
function allHuman(s:BrigadeState){return new Set(s.sectors.flatMap((_,i)=>['blue:'+i,'red:'+i]))}
function run(s:BrigadeState,seconds:number,humans=allHuman(s),escort=false){let next=0;for(let t=0;t<seconds;t+=.05){if(escort&&t>=next){for(let i=0;i<s.config.count;i++)logisticsActionForBattalion(s,i,'blue',brigadeRoadOptions(s));next=t+1}tickBrigade(s,.05,humans,[])}}
function post(id:string,x:number,y:number,troops:number):Outpost{return {id,side:'blue',x,y,troops,level:2,range:2,size:2,ready:true,buildTimer:0,buildDuration:3,connected:true,withdrawalLocked:false}}

test('front sizes preserve the central map and correct independent reserve totals',()=>{
 for(const count of [3,5,7,9] as const){const s=createBrigade({...config,count});assert.equal(initialReserve(count),50*(count+1));assert.equal(s.reserve.blue.reduce((a,b)=>a+b),initialReserve(count));assert.equal(s.reserve.red.reduce((a,b)=>a+b),initialReserve(count));assert.equal(s.sectors[Math.floor(count/2)].game.match.mapId,'brigade-4');assert.equal(new Set(s.sectors.map(v=>v.game.match.mapId)).size,count)}
})
test('reinforcements split equally with a remainder, regardless of previous base strength',()=>{
 const g=createBrigade(config).sectors[1].game;g.blueBases.forEach((b,i)=>b.troops=i*15);const before=g.blueBases.map(b=>b.troops);reinforceBase(g,'blue',77);assert.deepEqual(g.blueBases.map((b,i)=>b.troops-before[i]),[20,19,19,19]);assert.equal(g.redBases.reduce((n,b)=>n+b.troops,0),100)
})
test('legacy reserve is debited once and delivered only after travel',()=>{
 const s=createBrigade(config,true);s.sectors[0].game.blueBases.forEach(b=>b.lastRegen=1e9);assert.equal(applyBrigadeCommand(s,blue,{type:'reinforce',from:1,to:0,amount:77}),null);assert.equal(s.reserve.blue[1],123);assert.equal(s.sectors[0].game.blueBases[0].troops,25);const duration=s.convoys[0].duration;run(s,duration*.5);assert.equal(s.sectors[0].game.blueBases[0].troops,25);run(s,duration*.5+.1);assert.equal(s.convoys.length,0);assert.deepEqual(s.sectors[0].game.blueBases.map(b=>b.troops),[45,44,44,44]);assert.equal(s.reserve.blue[1],123)
})
test('brigade officers cannot issue direct tactical commands or spend opposing reserve',()=>{
 const s=createBrigade(config);assert.ok(applyBrigadeCommand(s,blue,{type:'deploy',sector:1,from:{col:5,row:17},to:{col:5,row:14},percent:50}));assert.ok(applyBrigadeCommand(s,{side:'blue',sector:1},{type:'reinforce',from:1,to:0,amount:50}));assert.ok(applyBrigadeCommand(s,{side:'blue',sector:1},{type:'fire',sector:0,to:{col:1,row:1}}));assert.equal(s.reserve.red[1],200)
})
test('neighbor reinforcement stays one group and finishes ordinary entrenchment',()=>{
 const s=createBrigade(config);s.convoys.push({id:1,side:'blue',from:0,to:1,amount:37,elapsed:0,duration:4,kind:'neighbor',entry:{col:0,row:16},final:1});run(s,4.2);const group=s.sectors[1].game.outposts.find(o=>o.x===0&&o.y===16)!;assert.equal(group.troops,37);assert.equal(group.ready,false);assert.ok(group.buildTimer>0);run(s,5);assert.equal(group.ready,true);assert.match(s.notices.at(-1)!.text,/37/)
})
test('one brigade order crosses intermediate districts automatically on the shared road geography',()=>{
 const s=createBrigade({...config,count:9}),options=brigadeRoadOptions(s)
 for(const sec of s.sectors){for(const b of [...sec.game.blueBases,...sec.game.redBases])b.troops=0}
 const p=options.rearGate!(s,0,'blue')!;s.sectors[0].game.outposts.push(post('convoy-source',p.col,p.row,30));gather(s,0,p.col,p.row)
 assert.equal(applyBrigadeCommand(s,blue,{type:'transfer',sector:0,to:8,percent:100,sourceId:'convoy-source'}),null)
 run(s,600,allHuman(s),true)
 assert.equal(s.transfers?.length,0);assert.equal(s.convoys.length,0)
 assert.equal(s.sectors[8].game.outposts.reduce((n,p)=>n+p.troops,0),30)
 assert.equal(s.sectors.slice(0,8).reduce((n,sec)=>n+sec.game.outposts.reduce((n,p)=>n+p.troops,0),0),0)
})
test('retreat target is held after it is reached',()=>{
 const s=createBrigade(config),sec=s.sectors[0];sec.game.blueBases.forEach(b=>b.troops=0);sec.game.redBases.forEach(b=>b.troops=0);sec.game.outposts.push(post('hold',5,15,40));sec.orders.blue.retreat={kind:'retreat',from:{col:5,row:10},to:{col:5,row:15},percent:75,at:0};const humans=allHuman(s);humans.delete('blue:0');run(s,7,humans);assert.equal(sec.game.columns.length,0);assert.equal(sec.game.outposts.find(o=>o.id==='hold')?.troops,40)
})
test('first artillery loss ends every district and simultaneous losses draw',()=>{
 const s=createBrigade(config);s.sectors[2].game.redArt.hp=0;tickBrigade(s,.05,allHuman(s),[]);assert.equal(s.winner,'blue');assert.deepEqual(s.lostSectors,[2]);assert.ok(s.sectors.every(v=>v.game.phase==='ended'));const both=createBrigade(config);both.sectors[0].game.blueArt.hp=0;both.sectors[2].game.redArt.hp=0;tickBrigade(both,.05,allHuman(both),[]);assert.equal(both.winner,'draw')
})

test('D1 online lifecycle: slots, roles, idempotence, snapshots, reconnect and result',async()=>{
 const sqlite=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync('drizzle/'+f,'utf8'))
 const db={prepare(sql:string){return {bind(...values:any[]){return {async first(){return sqlite.prepare(sql).get(...values)},async all(){return {results:sqlite.prepare(sql).all(...values)}},async run(){return {meta:sqlite.prepare(sql).run(...values)}}}}}},async batch(stmts:any[]){sqlite.exec('BEGIN');try{const out=[];for(const stmt of stmts)out.push(await stmt.run());sqlite.exec('COMMIT');return out}catch(error){sqlite.exec('ROLLBACK');throw error}}}
 const call=async(path:string,token:string,body?:unknown,terrain=true,intake=true,defense:boolean|1|2=true)=>{const response=await handleBrigadeRequest(new Request('https://example.test/api/brigade/'+path,{method:body===undefined?'GET':'POST',headers:{'x-combat-tactical-rules':'1',...(defense?{'x-combat-defense-rules':String(defense===true?2:defense)}:{}),...(terrain?{'x-combat-terrain-rules':'2'}:{}),...(intake?{'x-combat-artillery-mobility':'1','x-combat-reserve-intake':'1'}:{}),authorization:'Bearer test-'+token,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),{DB:db},{verifyPlayer:async(token:string)=>({uid:token})});return {status:response.status,data:await response.json()}}
 try{
  assert.equal((await call('create','old-host',{...config,count:9,nickname:'Old'},false)).status,409)
  assert.equal((await call('create','old-v83',{...config,count:9,nickname:'Old'},true,false)).status,409)
  const made=await call('create','host',{...config,count:9,nickname:'Host'});assert.equal(made.status,200);const code=made.data.code
  assert.equal((await call(code,'host',undefined,true,true,false)).status,409)
  assert.equal((await call(code,'host',undefined,true,true,1)).status,409)
  const legacyMade=await call('create','v1-host',{...config,count:9,nickname:'Legacy'},true,true,1)
  assert.equal(legacyMade.status,200)
  const legacyRoom=await call(legacyMade.data.code,'v1-host')
  assert.equal(legacyRoom.status,200);assert.equal(legacyRoom.data.config.defenseRules,1)
  assert.equal(validBrigadeSnapshot(createBrigade(legacyRoom.data.config,true),legacyRoom.data.config),true)
  assert.equal((await call(code,'host',undefined,false)).status,409)
  assert.equal((await call(code,'host',undefined,true,false)).status,409)
  assert.equal((await call(code+'/join','red',{side:'red',sector:-1})).status,200)
  assert.equal((await call(code+'/join','battalion',{side:'blue',sector:0})).status,200)
  assert.equal((await call(code+'/join','duplicate',{side:'blue',sector:0})).status,409)
  assert.equal((await call(code+'/start','red',{})).status,403)
  assert.equal((await call(code+'/start','host',{})).status,200)
  const c={command:{type:'reinforce',from:4,to:0,amount:50},requestId:'same-id-0001'}
  assert.equal((await call(code+'/command','battalion',c)).status,400)
  assert.equal((await call(code+'/command','host',c)).status,200);assert.equal((await call(code+'/command','host',c)).status,200)
  const room=(await call(code,'host')).data;assert.equal(room.commands.length,1);assert.equal((await call(code,'stranger')).data.snapshot,undefined)
  const state=createBrigade(room.config);assert.equal(validBrigadeSnapshot(state,room.config),true)
  assert.equal(room.config.defenseRules,2)
  assert.equal(validBrigadeSnapshot({...state,config:{...state.config,defenseRules:undefined}},room.config),false)
  assert.equal(validBrigadeSnapshot({...state,recording:{...state.recording,config:{...state.config,defenseRules:undefined}}},room.config),false)
  assert.equal((await call(code+'/sync','red',{snapshot:state,version:0,ack:0})).status,403)
  assert.equal((await call(code+'/sync','host',{snapshot:{...state,sectors:[{},{},{}]},version:0,ack:0})).status,400)
  applyBrigadeCommand(state,blue,room.commands[0].command)
  const ack=room.commands[0].id
  assert.equal((await call(code+'/sync','host',{snapshot:state,version:0,ack})).status,200)
  assert.equal((await call(code+'/sync','host',{snapshot:state,version:0,ack})).status,409)
  const resumed=(await call(code+'?version=-1','host')).data;assert.equal(resumed.version,1);assert.equal(resumed.ack,ack);assert.equal(resumed.commands.length,0);assert.equal(resumed.snapshot.reserve.blue[4],450)
  state.sectors[1].game.redArt.hp=0;tickBrigade(state,.05,allHuman(state),[])
  assert.equal((await call(code+'/sync','host',{snapshot:state,version:1,ack})).status,200)
  const finished=(await call(code,'red')).data;assert.equal(finished.status,'finished');assert.equal(finished.snapshot.winner,'blue')
 }finally{sqlite.close()}
})

test('absolute reserve task gathers only the deficit and does not scale with total strength',()=>{
 const s=createBrigade(config),sec=s.sectors[0],g=sec.game
 for(const base of [...g.blueBases,...g.redBases]){base.troops=0;base.lastRegen=1e9}
 g.outposts.push(post('collected',5,14,13),post('source',5,18,60))
 assert.equal(applyBrigadeCommand(s,blue,{type:'order',sector:0,kind:'reserve',from:{col:5,row:14},to:{col:5,row:14},percent:50,amount:35,radius:1.4}),null)
 const humans=allHuman(s);humans.delete('blue:0');run(s,25,humans)
 assert.equal(g.outposts.filter(o=>Math.hypot(o.x-5,o.y-14)<=1.4).reduce((n,o)=>n+o.troops,0),35)
 assert.equal(sec.orders.blue.reserve?.amount,35)
 assert.equal(g.columns.filter(c=>c.tx===5&&c.ty===14&&!c.arrived).length,0)
})

test('reserve count and colored order path validation reject malformed commands',()=>{
 const s=createBrigade(config),order={type:'order' as const,sector:0,kind:'reserve' as const,from:{col:5,row:14},to:{col:5,row:14},percent:50}
 for(const amount of [0,100,NaN,3.5])assert.ok(applyBrigadeCommand(s,blue,{...order,amount}))
 assert.equal(applyBrigadeCommand(s,blue,{...order,amount:1}),null)
 assert.ok(applyBrigadeCommand(s,blue,{...order,amount:35,path:[{col:30,row:0}]}))
 assert.equal(applyBrigadeCommand(s,blue,{type:'clear',sector:0,kind:'reserve'}),null)
 assert.equal(s.sectors[0].orders.blue.reserve,undefined)
})

test('manual criticality belongs to the local battalion and persists while a human commands it',()=>{
 const s=createBrigade(config)
 assert.ok(applyBrigadeCommand(s,blue,{type:'signal',sector:0,level:'critical'}))
 assert.ok(applyBrigadeCommand(s,{side:'blue',sector:1},{type:'signal',sector:0,level:'critical'}))
 assert.equal(applyBrigadeCommand(s,{side:'blue',sector:0},{type:'signal',sector:0,level:'critical'}),null)
 run(s,2);assert.equal(s.sectors[0].signals?.blue,'critical');assert.equal(s.sectors[1].signals?.blue,'normal')
 assert.equal(applyBrigadeCommand(s,{side:'blue',sector:0},{type:'signal',sector:0,level:'normal'}),null)
 assert.equal(s.sectors[0].signals?.blue,'normal')
})

test('selecting a field group transfers its specified count, not a percentage of the district',()=>{
 const s=createBrigade(config),g=s.sectors[0].game;g.outposts.push(post('chosen',7,16,30));gather(s,0,7,16)
 assert.equal(applyBrigadeCommand(s,blue,{type:'transfer',sector:0,to:2,amount:22,percent:100,sourceId:'chosen'}),null)
 assert.equal(s.transfers?.[0].amount,22)
 assert.deepEqual(s.transfers?.[0].cohort,{'chosen':22})
})

test('withdrawal arrives at the selected rear location',()=>{
 const s=createBrigade(config),g=s.sectors[0].game;g.outposts.push(post('ready',5,18,22));gather(s,0,5,18)
 assert.equal(applyBrigadeCommand(s,blue,{type:'withdraw',sector:0,to:2,amount:22,percent:100,sourceId:'ready'}),null)
 run(s,150,allHuman(s),true);assert.equal(s.reserve.blue[2],22);assert.equal(s.reserve.blue[0],0);assert.equal(g.outposts.some(o=>o.id==='ready'),false)
})

function gather(s:BrigadeState,sector:number,col:number,row:number){
 assert.equal(applyBrigadeCommand(s,blue,{type:'order',sector,kind:'reserve',from:{col,row},to:{col,row},percent:100,amount:35,radius:1.4}),null)
}
test('brigade bases never regenerate while ordinary combat retains regeneration',()=>{
 const s=createBrigade({...config,count:9});run(s,300)
 for(const sec of s.sectors)for(const bases of [sec.game.blueBases,sec.game.redBases])assert.equal(bases.reduce((n,b)=>n+b.troops,0),100)
 const normal=createBrigade(config).sectors[1].game
 for(let t=0;t<30;t+=.05)updateGameState(normal,.05)
 assert.ok(normal.blueBases.reduce((n,b)=>n+b.troops,0)>100)
})
test('only troops physically collected in an active green area are brigade reserves',()=>{
 const s=createBrigade(config),sec=s.sectors[0],g=sec.game;g.outposts.push(post('ordinary',6,15,12),post('outside',8,16,30))
 assert.deepEqual(collectedReserves(sec,'blue'),[])
 assert.match(applyBrigadeCommand(s,blue,{type:'transfer',sector:0,to:1,percent:100,sourceId:'ordinary'})!,/собранный резерв/)
 gather(s,0,6,15);assert.deepEqual(collectedReserves(sec,'blue').map(o=>o.id),['ordinary'])
 assert.ok(applyBrigadeCommand(s,blue,{type:'transfer',sector:0,to:1,percent:100,sourceId:'outside'}))
 g.outposts[0].x=0;assert.deepEqual(collectedReserves(sec,'blue'),[])
 g.outposts[0].x=6;delete sec.orders.blue.reserve;assert.deepEqual(collectedReserves(sec,'blue'),[])
})
test('percent transfers use only the selected collected group and keep troop totals',()=>{
 for(const percent of [25,50,75,100]){
 const s=createBrigade(config),sec=s.sectors[0],g=sec.game;g.outposts.push(post('reserve',5,18,37));gather(s,0,5,18)
 assert.equal(applyBrigadeCommand(s,blue,{type:'withdraw',sector:0,to:2,percent,sourceId:'reserve'}),null)
 assert.equal(s.transfers![0].amount,Math.floor(37*percent/100));run(s,150,allHuman(s),true)
 const delivered=s.reserve.blue[2];assert.equal(delivered,Math.floor(37*percent/100));assert.equal((g.outposts.find(o=>o.id==='reserve')?.troops??0)+delivered,37)
 }
})

test('fractional survivors use canonical percent rounding',()=>{
 const s=createBrigade(config);s.sectors[0].game.outposts.push(post('survivors',5,18,37.9));gather(s,0,5,18)
 assert.equal(applyBrigadeCommand(s,blue,{type:'withdraw',sector:0,to:2,percent:75,sourceId:'survivors'}),null)
 assert.equal(s.transfers?.[0].amount,28)
})

test('online route commands enforce roles and snapshots preserve paused physical convoys',()=>{
 const s=createBrigade(config)
 for(const c of [
  {type:'cancel-transfer',taskId:2}, {type:'reroute-transfer',taskId:2,kind:'withdraw',to:1},
  {type:'cancel-convoy',convoyId:3}, {type:'reroute-convoy',convoyId:3,kind:'rear',to:2},
 ]){assert.equal(validBrigadeCommand(c,blue,3),true);assert.equal(validBrigadeCommand(c,{side:'blue',sector:0},3),false)}
 assert.equal(validBrigadeCommand({type:'reroute-convoy',convoyId:2,kind:'rear',to:9},blue,3),false)
 applyBrigadeCommand(s,blue,{type:'reinforce',from:1,to:0,amount:50});run(s,2)
 const id=s.convoys[0].id;assert.equal(applyBrigadeCommand(s,blue,{type:'cancel-convoy',convoyId:id}),null)
 assert.equal(validBrigadeSnapshot(structuredClone(s),s.config),true)
 assert.equal(applyBrigadeCommand(s,{side:'red',sector:-1},{type:'reroute-convoy',convoyId:id,kind:'rear',to:2})!==null,true)
 const malformed=structuredClone(s);malformed.convoys[0].route![0].x=NaN;assert.equal(validBrigadeSnapshot(malformed,s.config),false)
})
