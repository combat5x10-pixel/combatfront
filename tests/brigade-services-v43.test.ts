import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {handleBrigadeRequest} from '../server/brigade.mjs'
import {createBrigade} from '../src/game/brigade/model'
import {emptyBriefing} from '../src/game/brigade/briefing'
test('saved briefings are account-scoped, conflict-checked and installed for both commanders at start',async()=>{
 const sqlite=new DatabaseSync(':memory:');for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync(`drizzle/${file}`,'utf8'))
 const DB={prepare(sql:string){return {bind(...v:any[]){return {async first(){return sqlite.prepare(sql).get(...v)},async all(){return {results:sqlite.prepare(sql).all(...v)}},async run(){return {meta:sqlite.prepare(sql).run(...v)}}}}}},async batch(stmts:any[]){const out=[];for(const s of stmts)out.push(await s.run());return out}}
 const blobs=new Map<string,string>(),REPLAYS={async put(k:string,v:string){blobs.set(k,v)},async get(k:string){return blobs.has(k)?{async json(){return JSON.parse(blobs.get(k)!)}}:null}}
 const call=async(path:string,user:string,body?:unknown)=>{const r=await handleBrigadeRequest(new Request(`https://test.local/api/brigade/${path}`,{method:body===undefined?'GET':'POST',headers:{'x-combat-tactical-rules':'1','x-combat-defense-rules':'2','x-combat-terrain-rules':'2','x-combat-artillery-mobility':'1','x-combat-reserve-intake':'1',authorization:'Bearer v43-'+user},body:body===undefined?undefined:JSON.stringify(body)}),{DB,REPLAYS},{verifyPlayer:async(t:string)=>({uid:t})});return {status:r.status,data:await r.json()}}
 try{
  const p=emptyBriefing();p.group.reservePercent=40
  assert.equal((await call('briefing','blue',{profile:p,version:0})).status,200)
  assert.equal((await call('briefing','blue',{profile:p,version:0})).status,409)
  assert.equal((await call('briefing','red')).data.profile,null)
  const code=(await call('create','blue',{count:9,difficulty:'basic',officers:'ai'})).data.code
  await call(`${code}/join`,'red',{side:'red',sector:-1})
  const red=emptyBriefing();red.group.attackPercent=25;await call('briefing','red',{profile:red,version:0})
  assert.equal((await call(`${code}/start`,'blue',{})).status,200)
  const room=(await call(code,'blue')).data,s=createBrigade(room.config)
  assert.equal(s.sectors[0].doctrine!.blue!.reservePercent,40);assert.equal(s.sectors[0].doctrine!.red!.attackPercent,25)
  const block={key:'frame-block-0001',start:0,frames:s.recording!.frames,events:[]}
  assert.equal((await call(`${code}/replay`,'red',block)).status,403)
  assert.equal((await call(`${code}/replay`,'blue',block)).status,200)
  assert.equal((await call(`${code}/replay`,'blue')).data.blocks.length,0)
  s.recording!.replayBlocks=[block.key];s.recording!.persistedThrough=0
  assert.equal((await call(`${code}/sync`,'blue',{snapshot:s,version:0,ack:0})).status,200)
  assert.equal((await call(`${code}/replay`,'blue')).data.blocks.length,1)
  assert.equal((await call(`${code}/replay`,'red')).status,403)
  assert.equal((await call(`${code}/replay`,'stranger')).status,403)
  s.winner='blue';s.sectors[0].game.redArt.hp=0;s.lostSectors=[0]
  await call(`${code}/sync`,'blue',{snapshot:s,version:1,ack:0})
  assert.equal((await call(`${code}/replay`,'red')).data.blocks.length,1)
 }finally{sqlite.close()}
})
