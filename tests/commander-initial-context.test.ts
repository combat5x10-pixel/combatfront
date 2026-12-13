import test from 'node:test'
import assert from 'node:assert/strict'
import {commanderAIInput,commanderContextDistrict,COMMANDER_INITIAL_BYTES} from '../server/ai-context.mjs'

const bytes=(value:any)=>Buffer.byteLength(JSON.stringify(value))
const read=(input:any)=>JSON.parse(input[0].content.split('\nAuthoritativeContext:\n')[1])
const schema={type:'object',properties:{replies:{type:'array'}},required:['replies']}
const cells=Array.from({length:200},(_,i)=>({col:i%10,row:Math.floor(i/10)}))
const fixture=()=>({
 profile:{group:{decisionMs:733,reservePercent:37},personal:{4:{decisionMs:517}},plans:{4:{defend:{path:[{col:0,row:9},{col:9,row:10}],radius:2}}},operations:Object.fromEntries(Array.from({length:9},(_,i)=>[i,{id:'operation-'+i,rows:[7,8,9],columns:[0,2,9],cells,coveragePercent:81,squadMin:7,squadMax:13,target:{col:9,row:3},experimental:true,intent:'Сохранять исходный рубеж и перекрывать наблюдаемый прорыв.'}])),standing:Array.from({length:60},()=>({summary:'Старый приказ. '.repeat(60)}))},
 replyTo:{id:'quoted-07',reportId:'battle-seven',speaker:'Верес',text:'Цитата полностью: «Ничего не меняй, сначала объясни поведение в РО-05».'.repeat(5)},
 maps:Array.from({length:9},(_,district)=>({district,name:'РО-'+(district+1),cellLegend:['reference','passable','elevation','speed','protection','artilleryProtection','observation','communications'],cells:cells.map((c,i)=>[String.fromCharCode(65+c.col)+(c.row+1),1,i%7,.8,.4,.5,.6,.7]),closedEdges:[['A1','B1']],crossings:[['B3','B4','переправа',1,1,.6]]})),
 report:{id:'battle-seven',count:9,side:'red',conclusion:'Поражение после прорыва в РО-05',causalAnalysis:{revision:3,hypotheses:[{id:'h5',evidenceIds:['e5'],counterEvidenceIds:['e6'],status:'supported'}],evidence:[{id:'e5',seconds:90},{id:'e6',seconds:92}]},strengthTimeline:{sampleColumns:['seconds','blue','red'],samples:[[0,100,100],[94,110,90]]},executionSummary:[{sector:4,startedAt:12,lastContact:90}],events:Array.from({length:1000},(_,i)=>({seconds:i,description:'Длинная точная запись приказа и перемещения. '.repeat(15)}))},
 persistentMemory:{revision:1,officers:{staff:{battles:101,wins:50,recent:[{id:'battle-seven',explanation:'Память о точном эпизоде. '.repeat(200)}]}}},
 rememberedConversation:Array.from({length:12},()=>({text:'Старый повторяющийся разговор. '.repeat(80)}))
})

test('aggregate initial context leaves archive headroom and preserves current query, citation, settings and linked evidence',()=>{
 const context=fixture(),before=structuredClone(context),text='В РО-05 наблюдался прорыв. Не меняй настройки. '+ 'Анализируй точные приказы. '.repeat(120)
 const history=Array.from({length:40},(_,i)=>({role:i%2?'assistant':'user',text:'Полная старая реплика '+i+' '+ 'Опыт прошлых боёв. '.repeat(90)}))
 const input=commanderAIInput({prompt:'Правила полномочий и исполнения.',context,history,text,schema})
 assert.ok(bytes({input,schema})+1024<=COMMANDER_INITIAL_BYTES)
 assert.equal(input.at(-1).content,text)
 const packed=read(input)
 assert.deepEqual(packed.profile.operations,context.profile.operations)
 assert.deepEqual(packed.profile.group,context.profile.group)
 assert.deepEqual(packed.profile.personal,context.profile.personal)
 assert.deepEqual(packed.profile.plans,context.profile.plans)
 assert.deepEqual(packed.replyTo,context.replyTo)
 assert.deepEqual(packed.maps.find((m:any)=>m.district===4),context.maps[4])
 assert.deepEqual(packed.report.causalAnalysis,context.report.causalAnalysis)
 assert.deepEqual(packed.report.strengthTimeline,context.report.strengthTimeline)
 assert.equal(packed.persistentMemory.officers.staff.battles,101)
 assert.ok(packed.contextCoverage.omitted.includes('report.events'))
 assert.ok(packed.report.archive.candidatePaths.includes('brigadeInvestigation'))
 assert.ok(packed.report.archive.candidatePaths.includes('operationResults'))
 assert.ok(!packed.report.archive.candidatePaths.includes('causalAnalysis'))
 assert.equal(packed.report.archive.id,'battle-seven')
 assert.deepEqual(context,before)
 for(const message of input.slice(1,-1))assert.ok(history.some(h=>h.role===message.role&&h.text===message.content))
})

test('large required plans use lossless coordinate references rather than dropping targets',()=>{
 const context=fixture()
 const before=structuredClone(context)
 const input=commanderAIInput({prompt:'Полномочия. '.repeat(800),context,history:[],text:'РО-05: сохрани все цели.',schema,maxBytes:50000})
 const packed=read(input)
 assert.ok(bytes({input,schema})+1024<=50000)
 assert.ok(packed.coordinateArrays)
 for(const [id,operation] of Object.entries(packed.profile.operations) as any){
  assert.deepEqual(packed.coordinateArrays[operation.cells.coordinateArrayRef].map(([col,row]:number[])=>({col,row})),context.profile.operations[id].cells)
  assert.equal(operation.coveragePercent,81);assert.equal(operation.squadMin,7);assert.equal(operation.squadMax,13)
 }
 assert.deepEqual(context,before)
})

test('enemy settings remain exact and ambiguous RO requests do not silently select one district',()=>{
 const context={settings:{staff:{decisionMs:300,reservePercent:20},officers:{4:{decisionMs:500,flankDefense:73}}},selection:{mode:'battalion',officer:4},report:{id:'enemy-report',count:1,events:Array.from({length:1000},()=>({description:'Запись. '.repeat(100)}))}}
 const input=commanderAIInput({prompt:'Правила.',context,history:[],text:'Проверь РО-05.',schema})
 assert.deepEqual(read(input).settings,context.settings)
 assert.equal(read(input).report.archive.source,'enemy-reports')
 assert.equal(commanderContextDistrict('прорыв в ро-05, РО-05 стоял'),4)
 assert.equal(commanderContextDistrict('РО-01 и РО-05'),null)
 assert.equal(commanderContextDistrict('районе обороны 09'),8)
})

test('compacted context does not claim unselected archives exist and enemy locators keep their perspective',()=>{
 const context=fixture();delete context.report
 const input=commanderAIInput({prompt:'Правила.',context,history:[],text:'Что делать с планом?',schema})
 const packed=read(input)
 assert.match(packed.contextCoverage.note,/Бой не приложен/)
 assert.doesNotMatch(packed.contextCoverage.note,/используй inspect/iu)
 const enemy=fixture();enemy.report={...enemy.report,focusedPerspective:'enemy',enemyDebrief:{operationResults:[{sector:4,startedAt:11}]}}
 const result=read(commanderAIInput({prompt:'Правила.',context:enemy,history:[],text:'Разбери РО-05.',schema}))
 assert.ok(result.report.archive.candidatePaths.includes('enemyDebrief.operationResults'))
 assert.ok(result.report.archive.candidatePaths.includes('enemyDebrief.brigadeInvestigation'))
})
