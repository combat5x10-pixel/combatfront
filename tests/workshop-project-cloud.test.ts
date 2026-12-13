import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import {handleWorkshopProjects} from '../server/workshop-projects'
import {pinTacticMap,onTacticMap} from '../server/tactical-map-publication'
import {canonicalProjectJson,projectHash} from '../shared/workshop-project'
import {getMapDefinition,isMapId} from '../src/core/maps/catalog'
import {type WorkshopMapId} from '../src/core/maps/types'
import {defaultTactic} from '../src/game/tactics/domain'
import {startTacticVerification,advanceTacticVerification} from '../src/game/tactics/verification'
import {enemyDefaults} from '../src/core/enemy-ai'

function database(){
 const sql=new DatabaseSync(':memory:')
 for(const f of ['0024_workshop_project_revisions','0025_tactical_map_publications'])sql.exec(readFileSync('drizzle/'+f+'.sql','utf8'))
 return {sql,db:{prepare(query:string){const stmt=sql.prepare(query);return {bind(...args:any[]){return {
  async first(){return stmt.get(...args)},async all(){return {results:stmt.all(...args)}},async run(){return {meta:{changes:Number(stmt.run(...args).changes)}}},
 }}}}}}
}
const recipe={schema:1,seed:4,baseId:'steppe',cells:Array.from({length:200},()=>({}))}
async function project(name:string){
 const content={format:'kombat-map-project',version:1,exportedAt:1000,name,map:recipe,images:[]}
 return {...content,sha256:await projectHash(canonicalProjectJson(content))}
}

test('map project cloud revisions survive response loss, parallel edits and account changes',async()=>{
 const {sql,db}=database(),objects=new Map<string,string>()
 const env={DB:db,REPLAYS:{async put(k:string,v:string){objects.set(k,v)},async delete(k:string){objects.delete(k)},async get(k:string){return objects.has(k)?{json:()=>JSON.parse(objects.get(k)!)}:null}}}
 const send=(route:string,uid:string,body?:unknown)=>handleWorkshopProjects(new Request('https://game.test/api/workshop-projects'+route,{method:body?'POST':'GET',headers:{authorization:'Bearer '+uid},...(body?{body:JSON.stringify(body)}:{})}),env,{identify:async token=>({uid:token}),now:()=>12345})
 try {
 const id='/'+randomUUID(),a=await project('Первая'),b=await project('Вторая'),c=await project('Третья')
 const create={project:a,requestId:randomUUID(),expectedRevision:0}
 const first=await send(id,'p1',create)
 assert.equal(first.status,200);assert.equal((await first.json()).revision,1)
 assert.equal((await send(id,'other')).status,404)
 assert.deepEqual((await (await send('','other')).json()).projects,[])
 assert.deepEqual((await (await send(id,'p1')).json()).project,a)
 assert.equal((await send(id,'p1',{...create,project:c})).status,409)
 assert.equal((await send(id,'p1',{...create,requestId:randomUUID(),project:{...a,name:'Broken'}})).status,400)
 const results=await Promise.all([b,c].map(q=>send(id,'p1',{project:q,requestId:randomUUID(),expectedRevision:1})))
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
 assert.equal(objects.size,2)
 assert.equal((await (await send(id,'p1',create)).json()).revision,1)
 const latest=await (await send(id,'p1')).json()
 assert.equal(latest.revision,2);assert.ok([b.sha256,c.sha256].includes(latest.project.sha256))
 const list=await (await send('','p1')).json()
 assert.equal(list.projects.length,1);assert.equal(list.projects[0].sha256,latest.project.sha256);assert.equal(list.next,null)
 }finally{sql.close()}
})

test('custom tactics run on their immutable account-owned map and release it after each simulation slice',async()=>{
 const {sql,db}=database()
 const sourceId=randomUUID(),revision=3,artKey='b'.repeat(64),imageHash='c'.repeat(64)
 const id=('workshop-map-'+createHash('sha256').update(JSON.stringify([sourceId,revision,artKey,imageHash])).digest('hex')) as WorkshopMapId
 const record={sourceId,revision,artKey,imageHash,name:'Сад',recipe}
 try{
 await pinTacticMap(db,'a',id,record)
 await pinTacticMap(db,'a',id,record)
 await assert.rejects(()=>pinTacticMap(db,'a',id,{...record,imageHash:'d'.repeat(64)}),{status:400})
 await assert.rejects(()=>pinTacticMap(db,'a',id,{...record,recipe:{...recipe,seed:5}}),{status:409})
 await assert.rejects(()=>onTacticMap(db,'b',id,()=>true),{status:409})
 const plan=defaultTactic('friendly:0','battalion',id)
 const cp=startTacticVerification(plan,{...plan,settings:{decisionMs:750}},enemyDefaults('exam'))
 assert.ok(cp.fixtures.every(f=>f.mapId===id))
 let checkpoint=await onTacticMap(db,'a',id,()=>advanceTacticVerification(cp,{maxTicks:2,maxNewScenarios:1,budgetMs:1000}))
 assert.equal(checkpoint.active?.bout.game.match.mapId,id)
 assert.equal(isMapId(id),false)
 checkpoint=await onTacticMap(db,'a',id,()=>advanceTacticVerification(JSON.parse(JSON.stringify(checkpoint)),{maxTicks:2,maxNewScenarios:0,budgetMs:1000}))
 assert.ok(checkpoint.active)
 await assert.rejects(()=>onTacticMap(db,'a',id,()=>{assert.equal(getMapDefinition(id).name,'Сад');throw Error('interrupted')}),/interrupted/)
 assert.equal(isMapId(id),false)
 }finally{sql.close()}
})
