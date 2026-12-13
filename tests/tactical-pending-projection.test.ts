import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {tacticalPendingCounts} from '../server/tactical-work-progress'
import {handleAcademy,readOperationalAcademy} from '../server/academy'

function fixture(migrations=true){
 const sql=new DatabaseSync(':memory:'),queries:string[]=[]
 if(migrations)for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+file,'utf8'))
 const statement=(query:string,args:any[]=[])=>({bind(...values:any[]){return statement(query,values)},async first(){queries.push(query);return sql.prepare(query).get(...args)??null},async all(){queries.push(query);return {results:sql.prepare(query).all(...args).map(row=>({...row}))}},async run(){throw new Error('Projection must be read-only')}})
 return {sql,db:{prepare:statement},queries}
}

test('academy view reports every active tactical candidate without loading payloads or leaking another account',async t=>{
 const f=fixture();t.after(()=>f.sql.close())
 const insert=f.sql.prepare('INSERT INTO tactical_candidates(uid,id,commander,mode,map_id,status,revision,lease_until,created_at,updated_at,payload) VALUES(?,?,?,?,?,?,1,0,1,1,?)')
 for(let i=0;i<25;i++)insert.run('owner','pending-'+i,'friendly:7','battalion','flat-v1',['queued','testing','verified'][i%3],'unreadable archived tape')
 insert.run('owner','brigade-pending','friendly:7','brigade','any','queued','unreadable archived tape')
 for(const status of ['applied','blocked','rejected'])insert.run('owner',status,'friendly:7','battalion','flat-v1',status,'unreadable archived tape')
 insert.run('another-owner','private','enemy:4','battalion','any','testing','private tape')
 const expected=[{commander:'friendly:7',mode:'battalion',count:25},{commander:'friendly:7',mode:'brigade',count:1}]
 assert.deepEqual(await tacticalPendingCounts(f.db,'owner'),expected)
 const view:any=await handleAcademy({db:f.db,uid:'owner',body:{},now:1,request:new Request('https://game.test/academy?observe=1')})
 assert.deepEqual(view.tacticalPending,expected)
 assert.equal((await readOperationalAcademy(f.db,'owner') as any).tacticalPending,undefined,'queue counters must not inflate every battle snapshot')
 assert.ok(f.queries.filter(q=>q.includes('FROM tactical_candidates')).every(q=>!q.includes('payload')))
 assert.deepEqual(await tacticalPendingCounts(f.db,'empty-owner'),[])
})

test('missing candidate schema is unknown rather than a fabricated zero or a write during read',async t=>{
 const f=fixture(false);t.after(()=>f.sql.close())
 assert.equal(await tacticalPendingCounts(f.db,'owner'),undefined)
 assert.equal(f.sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().length,0)
})
