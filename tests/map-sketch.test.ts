import test from 'node:test'
import assert from 'node:assert/strict'
import {handleMapSketch} from '../server/map-sketch.mjs'

const env={OPENAI_API_KEY:'test',AI_DAILY_BUDGET_USD:0,AI_ACCOUNT_DAILY_BUDGET_USD:0}
const uri='https://example.invalid/api/map-sketch'
const input={comment:'Старая мельница среди заливных лугов',cells:[15,16,25,26]}
const post=(body:unknown=input)=>new Request(uri,{method:'POST',body:JSON.stringify(body)})
const verifyPlayer=async()=>({uid:'artist'})

test('sketch supplies the real catalog, bounds input and never applies tiles outside the selection',async()=>{
 let calls=0
 const steps=[{id:'farm',cells:[15]},{id:'flood-meadow',cells:[16,25,26]}]
 const deps={verifyPlayer,fetcher:async(_url:string,options:RequestInit)=>{
  calls++
  const body=JSON.parse(String(options.body))
  assert.equal(body.text.format.strict,true)
  assert.equal(body.text.format.name,'workshop_sketch')
  assert.equal(body.store,false)
  assert(body.text.format.schema.properties.steps.items.properties.id.enum.includes('flood-meadow'))
  assert.deepEqual(JSON.parse(body.input),input)
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({steps})}]}]})
 }}
 assert.equal((await handleMapSketch(post(),env)).status,401)
 assert.equal((await handleMapSketch(post({...input,cells:[200]}),env,deps)).status,400)
 assert.equal((await handleMapSketch(post({...input,comment:'x'.repeat(9000)}),env,deps)).status,413)
 const ready=await handleMapSketch(post(),env,deps)
 assert.equal(ready.status,200)
 assert.deepEqual(await ready.json(),{steps})
 steps[0].cells=[99]
 assert.equal((await handleMapSketch(post(),env,deps)).status,502)
 steps[0]={id:'unknown',cells:[15]}
 assert.equal((await handleMapSketch(post(),env,deps)).status,502)
 steps.length=0
 assert.equal((await handleMapSketch(post(),env,deps)).status,422)
 assert.equal(calls,4)
})
