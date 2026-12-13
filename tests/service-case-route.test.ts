import test from 'node:test'
import assert from 'node:assert/strict'
import { handleServiceInvestigations } from '../server/service-investigations.mjs'
import { serviceCaseRoute, serviceCaseSelection } from '../src/ui/serviceCaseRoute'

const id='brigade:br-old-battle:artillery-2'
const saved={id,battleId:'br-old-battle',mode:'brigade',status:'closed_training_required',subject:{id:'artillery-2'},resolution:{reason:'Назначены испытания'},updatedAt:12}
function fixture(owner='owner') {
 const calls:Array<{sql:string;params:unknown[]}>=[]
 const db={prepare(sql:string){return {bind(...params:unknown[]){calls.push({sql,params});return {async first(){return params[0]==='owner'&&params[1]===id?{payload:JSON.stringify(saved),version:7}:null}}}}}}
 const request=(caseId=id)=>new Request(`https://game.test/api/service-investigations?caseId=${encodeURIComponent(caseId)}`,{headers:{authorization:'Bearer player'}})
 return {calls,db,request,deps:{verifyPlayer:async()=>owner?{uid:owner}:null,now:()=>100}}
}

test('closed dossier message opens its exact saved case outside the list without advancing any investigation',async()=>{
 const f=fixture(),response=await handleServiceInvestigations(f.request(),{DB:f.db},f.deps)
 assert.equal(response.status,200)
 const result=await response.json()
 assert.deepEqual(result.case,{...saved,version:7})
 assert.equal(f.calls.length,1)
 assert.match(f.calls[0].sql,/^SELECT .*WHERE uid=\? AND id=\?/)
 assert.deepEqual(f.calls[0].params,['owner',id])
 const selection=serviceCaseSelection(id,[{id:'unrelated',status:'review_open',subject:{}},result.case])
 assert.equal(selection?.item.id,id);assert.equal(selection?.filter,'closed')
 assert.equal(serviceCaseSelection('missing',[result.case]),undefined)
})

test('exact dossier lookup cannot cross accounts or invent a substitute case',async()=>{
 for(const [owner,expected] of [['other',404],['',401]] as const){
  const f=fixture(owner),response=await handleServiceInvestigations(f.request(),{DB:f.db},f.deps)
  assert.equal(response.status,expected)
  assert.equal('case' in await response.json(),false)
  if(!owner)assert.equal(f.calls.length,0)
 }
 const f=fixture(),invalid=await handleServiceInvestigations(f.request('../other'),{DB:f.db},f.deps)
 assert.equal(invalid.status,400);assert.equal(f.calls.length,0)
})

test('message navigation requires its original owner and exact valid case; generic cases entry remains available',()=>{
 assert.deepEqual(serviceCaseRoute({caseId:id,ownerUid:'owner'},'owner'),{section:'investigations',caseId:id,ownerUid:'owner'})
 assert.equal(serviceCaseRoute({caseId:id,ownerUid:'owner'},'other'),null)
 assert.equal(serviceCaseRoute({caseId:id},'owner'),null)
 assert.equal(serviceCaseRoute({caseId:id,ownerUid:'owner'},undefined),null)
 assert.equal(serviceCaseRoute({caseId:'undefined',ownerUid:'owner'},'owner'),null)
 assert.deepEqual(serviceCaseRoute(undefined,'owner'),{section:'investigations'})
 assert.deepEqual(serviceCaseRoute({section:'investigations'},'owner'),{section:'investigations'})
 assert.equal(serviceCaseSelection('open',[{id:'open',status:'awaiting_explanation',subject:{}}])?.filter,'open')
})
