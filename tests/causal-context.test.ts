import test from 'node:test'
import assert from 'node:assert/strict'
import {aiInvestigation,aiReport} from '../server/ai-context.mjs'
import {experienceFindings} from '../src/game/staffExperience'

const investigation={revision:1,headline:'Сосредоточение обеспечило продвижение',mainHypothesisId:'main',hypotheses:[
 {id:'main',mechanism:'concentration',status:'supported',claim:'Группа прошла прикрытие',side:'blue',favorable:true,startSeconds:250,endSeconds:285,evidenceIds:['position'],counterEvidenceIds:['support'],missingEvidence:['Нет контрфактического прогона']},
 {id:'other',status:'insufficient',claim:'Огонь помог группе',evidenceIds:['support'],counterEvidenceIds:[],missingEvidence:['Нет привязки урона к группе']},
],evidence:[{id:'position',description:'Состав и позиции группы'},{id:'support',description:'Одновременно работала артиллерия'}],episodes:[],limitations:['Гипотеза не единственная причина']}

test('AI causal projection preserves support, counterevidence, uncertainty and side together',()=>{
 const projected=aiInvestigation(investigation)
 assert.deepEqual(projected.evidence.map((e:any)=>e.id),['position','support'])
 assert.equal(projected.hypotheses[0].side,'blue')
 assert.equal(projected.hypotheses[0].start,250)
 assert.deepEqual(projected.hypotheses[0].counterEvidenceIds,['support'])
 assert.equal(projected.hypotheses[1].status,'insufficient')
 assert.equal(aiReport({count:1,tactical:{investigation},side:'blue'}).causalAnalysis.mainHypothesisId,'main')
 const next=aiReport({count:1,tactical:{investigation:{...investigation,revision:3,outcomeFactorIds:['main'],hypotheses:investigation.hypotheses.map(h=>({...h,outcomeConfidence:'likely'}))}},side:'blue'}).causalAnalysis
 assert.equal(next.revision,3)
 assert.deepEqual(next.outcomeFactorIds,['main'])
 assert.equal(next.mainHypothesisId,'main')
 assert.deepEqual(next.hypotheses[0].counterEvidenceIds,['support'])
 assert.equal(next.hypotheses[0].outcomeConfidence,'likely')
})

test('an oversized evidence package is omitted as a whole instead of leaving an unsupported headline',()=>{
 const huge={...investigation,evidence:Array.from({length:1000},(_,i)=>({id:'position',description:'x'.repeat(1000),entityIds:[String(i)]}))}
 const projected=aiInvestigation(huge,{maxBytes:1200})
 assert.equal(projected.mainHypothesisId,null)
 assert.deepEqual(projected.hypotheses,[])
 assert.match(projected.limitations[0],/не передан/)
})

test('historical mechanism comparison includes failures and never counts repeated terminal facts as a tactic',()=>{
 const current:any={id:'now',context:'same',finishedAt:10,outcome:'victory',facts:[],mechanisms:[{mechanism:'concentration',status:'supported',favorable:true}]}
 const prior=[{...current,id:'a',finishedAt:1},{...current,id:'b',finishedAt:2,outcome:'defeat'},{...current,id:'c',finishedAt:3,mechanisms:[]}]
 const lines=experienceFindings(prior,current).join('\n')
 assert.match(lines,/побед в этих боях — 1, остальных исходов — 1/)
 assert.match(lines,/В других разобранных боях — 1 побед из 1/)
 assert.match(lines,/не доказательство причины/)
 const legacy=experienceFindings(prior.map(({mechanisms,...p})=>p),current).join('\n')
 assert.match(legacy,/не считаются доказательствами повторяющегося приёма/)
})
