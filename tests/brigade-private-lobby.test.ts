import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {brigadeControllers} from '../src/game/brigade/controllers'
import {createBrigade,tickBrigade} from '../src/game/brigade/model'

function fixture(){
 const sqlite=new DatabaseSync(':memory:')
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync(`drizzle/${file}`,'utf8'))
 const DB={prepare(sql:string){return {bind(...v:any[]){return {async first(){return sqlite.prepare(sql).get(...v)},async all(){return {results:sqlite.prepare(sql).all(...v)}},async run(){return {meta:sqlite.prepare(sql).run(...v)}}}}}},async batch(stmts:any[]){sqlite.exec('BEGIN');try{const out=[];for(const s of stmts)out.push(await s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}}
 const call=async(path:string,user:string,body?:unknown)=>{const r=await handleBrigadeRequest(new Request(`https://test.local/api/brigade/${path}`,{method:body===undefined?'GET':'POST',headers:{'x-combat-terrain-rules':'2','x-combat-artillery-mobility':'1','x-combat-reserve-intake':'1',authorization:'Bearer private-lobby-'+user},body:body===undefined?undefined:JSON.stringify(body)}),{DB},{verifyPlayer:async(t:string)=>({uid:t})});return {status:r.status,data:await r.json()}}
 return {sqlite,call}
}
const config={count:9,officers:'people',difficulty:'basic'}
test('private lobby: no enemy roster, fixed sides, seat changes and host battalion start',async()=>{
 const {sqlite,call}=fixture()
 try{
  const made=await call('create','host',{...config,seat:{side:'red',sector:8},nickname:'Hidden red commander'});assert.equal(made.status,200);const code=made.data.code
  const publicRoom=(await call(code,'visitor')).data
  assert.deepEqual(publicRoom.members,[]);assert.equal(publicRoom.me,null);assert.equal(publicRoom.ownSide,null);assert.equal(publicRoom.controlledSeats,undefined);assert.equal(publicRoom.config.briefings,undefined)
  assert.equal((await call(code+'/select-side','visitor',{side:'blue'})).status,200)
  assert.equal((await call(code+'/select-side','visitor',{side:'red'})).status,403)
  assert.equal((await call(code+'/join','visitor',{side:'red',sector:8})).status,403)
  assert.equal((await call(code+'/join','visitor',{side:'blue',sector:0,nickname:'Blue only'})).status,200)
  assert.equal((await call(code+'/join','friend',{side:'red',sector:4,nickname:'Red only'})).status,200)
  const blueRoom=(await call(code,'visitor')).data,hostRoom=(await call(code,'host')).data
  assert.deepEqual(blueRoom.members.map((m:any)=>m.nickname),['Blue only'])
  assert.deepEqual(hostRoom.members.map((m:any)=>m.nickname),['Red only','Hidden red commander'])
  assert.equal(hostRoom.controlledSeats,undefined);assert.equal(hostRoom.config.briefings,undefined)
  assert.ok(!JSON.stringify(blueRoom).includes('Hidden red commander'))
  assert.equal((await call(code+'/join','host',{side:'red',sector:4})).status,409,'occupied move preserves the old seat')
  assert.equal((await call(code,'host')).data.me.sector,8)
  assert.equal((await call(code+'/join','host',{side:'red',sector:7,nickname:'Host'})).status,200)
  assert.equal((await call(code,'host')).data.me.sector,7)
  assert.equal((await call(code+'/join','probe',{side:'red',sector:4})).status,409)
  assert.equal((await call(code+'/join','probe',{side:'blue',sector:4})).status,403,'even a failed join commits side before checking occupancy')
  assert.equal((await call(code+'/leave','visitor',{})).status,200)
  assert.equal((await call(code+'/join','visitor',{side:'red',sector:0})).status,403,'leave/rejoin cannot spy on the opposing roster')
  assert.equal((await call(code+'/join','visitor',{side:'blue',sector:0})).status,200)
  assert.equal((await call(code+'/start','visitor',{})).status,403)
  assert.equal((await call(code+'/start','host',{})).status,200,'both brigadiers can be AI')
  const playing=(await call(code,'host')).data
  assert.equal(playing.controlledSeats.length,3);assert.ok(playing.controlledSeats.every((s:any)=>s.nickname===undefined&&s.uid===undefined))
  assert.equal((await call(code,'visitor')).data.controlledSeats,undefined)
  assert.equal((await call(code+'/join','host',{side:'red',sector:6})).status,409)
  assert.equal((await call(code+'/start','host',{})).status,409)
  const c={command:{type:'fire',sector:7,to:{col:4,row:5}},requestId:'seat-check-0001'}
  assert.equal((await call(code+'/command','host',c)).status,200)
  assert.equal((await call(code+'/command','host',{...c,command:{...c.command,sector:6}})).status,400)
 }finally{sqlite.close()}
})
test('only nine-district games can be created or resumed for play, historical records remain readable',async()=>{
 const {sqlite,call}=fixture()
 try{
  for(const count of [3,5,7])assert.equal((await call('create','host',{...config,count})).status,400)
  for(const seat of [{side:'red',sector:9},{side:'blue',sector:-2},{side:'green',sector:2}])assert.equal((await call('create','host',{...config,seat})).status,400)
  for(const side of ['blue','red'])for(const sector of Array.from({length:10},(_,i)=>i-1)){
   const user=side+sector,code=(await call('create',user,{...config,seat:{side,sector}})).data.code
   assert.deepEqual((await call(code,user)).data.me,{side,sector})
   assert.equal((await call(code+'/start',user,{})).status,200)
  }
  const code=(await call('create','legacy',config)).data.code
  sqlite.prepare("UPDATE brigade_rooms SET config=json_set(config,'$.count',3) WHERE code=?").run(code)
  sqlite.prepare('DELETE FROM brigade_sides WHERE room=?').run(code)
  assert.equal((await call(code,'legacy')).status,200)
  assert.equal(sqlite.prepare('SELECT side FROM brigade_sides WHERE room=?').get(code)!.side,'blue','old membership acquires a durable side without a migration backfill')
  for(const action of ['join','start','command','sync'])assert.equal((await call(code+'/'+action,'legacy',{side:'blue',sector:0})).status,409)
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM brigade_rooms WHERE code=?').get(code)!.n,1)
 }finally{sqlite.close()}
})
test('human battalions on either side retain tactical control while both vacant brigadiers run AI',()=>{
 for(const side of ['blue','red'] as const)for(const sector of [0,4,8]){
  const {humans,aiCommanders}=brigadeControllers([{side,sector,seen:1000}],1000)
  assert.deepEqual([...humans],[`${side}:${sector}`]);assert.deepEqual(aiCommanders,['blue','red'])
  const state=createBrigade({count:9,seed:92,difficulty:'basic',officers:'ai'})
  for(let i=0;i<200;i++)tickBrigade(state,.05,humans,aiCommanders)
  assert.equal(state.sectors[sector].game.columns.filter(c=>c.side===side).length,0,'AI must not issue deployment for a human battalion')
 }
 assert.deepEqual(brigadeControllers([{side:'red',sector:-1,seen:1000}],1000).aiCommanders,['blue'])
 assert.deepEqual(brigadeControllers([{side:'blue',sector:4,seen:1}],21001).aiCommanders,['blue','red'])
 assert.equal(brigadeControllers([{side:'blue',sector:4,seen:1}],21001).humans.size,0)
})
