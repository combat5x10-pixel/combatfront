import test from 'node:test'
import assert from 'node:assert/strict'
import {matchTools} from '../src/core/maps/workshopCatalog'
import {planMapComment} from '../src/ui/mapEditorComment'
import {parseInstitutionProgram,institutionMessageTargets} from '../src/game/academy/programs'

test('translated map commands resolve to the same canonical tools and placement',()=>{
 assert.deepEqual(matchTools('Дорога, лес, река'),matchTools('road, forest, river'))
 assert.deepEqual(matchTools('Дорога, ліс, річка'),['road','wood','river'])
 const selection=Array.from({length:100},(_,i)=>i)
 const ru=planMapComment('Нарисуй дорогу слева',selection,7)
 assert.equal(ru.steps.length,1)
 assert.deepEqual(planMapComment('Draw a road on the left',selection,7),ru)
 assert.deepEqual(planMapComment('Намалюй дорогу зліва',selection,7),ru)
})

test('English and Ukrainian Academy requests preserve recipient selection and discussion safeguards',()=>{
 const ru=parseInstitutionProgram('Обучи всех комбатов разведке','academy')
 assert.ok(ru);assert.equal(ru.commanders.length,18)
 assert.deepEqual(parseInstitutionProgram('Train all commanders in reconnaissance','academy'),ru)
 assert.deepEqual(parseInstitutionProgram('Навчи усіх комбатів розвідки','academy'),ru)
 for(const phrase of ["Don't train all commanders in reconnaissance",'Please explain how to train all commanders in reconnaissance','Не треба навчати усіх комбатів розвідки','Only explain reconnaissance training'])assert.equal(parseInstitutionProgram(phrase,'academy'),undefined,phrase)
 assert.deepEqual(institutionMessageTargets('Falcon and Granite'),{commanders:['friendly:1','friendly:6'],ambiguous:true})
 assert.deepEqual(institutionMessageTargets('Сокіл та Граніт'),{commanders:['friendly:1','friendly:6'],ambiguous:true})
 assert.equal(parseInstitutionProgram('Train Falcon and Unknown in reconnaissance','academy'),undefined)
})
