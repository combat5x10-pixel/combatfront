import test from 'node:test'
import assert from 'node:assert/strict'
import {createMap} from '../src/core/maps/mapWorkshop'
import {assessMapArtwork} from '../src/core/maps/mapBlueprintCheck'
import type {ArtworkTerrain} from '../src/core/maps/workshopArtworkTerrain'
import {MapArtReviewError} from '../src/game/mapArt'
import {canRetryMapArtReview,updateMapArtReviewStatus} from '../src/ui/mapArtReviewStatus'

test('opening and reconnecting to a review cannot retain a previously enabled acceptance control',()=>{
  const status={textContent:'Схема сверена'},accept={disabled:false,textContent:'Принять к бою'}
  updateMapArtReviewStatus(status,accept,{state:'checking',message:'Сверяем снимок со схемой…'})
  assert.equal(accept.disabled,true)
  assert.equal(accept.textContent,'Ожидаем проверки')
  updateMapArtReviewStatus(status,accept,{state:'reconnecting',message:'Восстанавливаем связь с проверкой…'})
  assert.equal(accept.disabled,true)
  assert.equal(status.textContent,'Восстанавливаем связь с проверкой…')
})

test('a Safari transport failure stays blocked and describes recovery of the saved photograph',()=>{
  const status={textContent:''},accept={disabled:false,textContent:'Принять к бою'}
  updateMapArtReviewStatus(status,accept,{state:'failed',error:new TypeError('Load failed')})
  assert.equal(accept.disabled,true)
  assert.equal(accept.textContent,'Проверка не завершена')
  assert.match(status.textContent,/состояние сохранённого снимка/)
  assert.doesNotMatch(status.textContent,/Load failed|Принять|генераци/)
})

test('a terminal review failure preserves the explanation without opening acceptance',()=>{
  const status={textContent:''},accept={disabled:false,textContent:'Принять к бою'}
  updateMapArtReviewStatus(status,accept,{state:'failed',error:new Error('Сервер не сохранил завершённую проверку.')})
  assert.equal(accept.disabled,true)
  assert.equal(accept.textContent,'Проверка не завершена')
  assert.match(status.textContent,/Сервер не сохранил завершённую проверку/)
})

test('paid review retry is offered only for a typed server-authorized terminal failure',()=>{
  assert.equal(canRetryMapArtReview(new MapArtReviewError('Проверка завершилась ошибкой.',true)),true)
  assert.equal(canRetryMapArtReview(new MapArtReviewError('Состояние ещё неизвестно.')),false)
  assert.equal(canRetryMapArtReview(new TypeError('Load failed')),false)
  assert.equal(canRetryMapArtReview(Object.assign(new Error('Сбой.'),{canRetryReview:true})),false)
  assert.equal(canRetryMapArtReview({canRetryReview:true}),false)
})

for(const verdict of ['mismatch','diagrammatic','uncertain','directional'] as const){
  test('completed '+verdict+' review enables manual acceptance without clearing the finding',()=>{
    const terrain:ArtworkTerrain={schema:1,rows:Array(20).fill('ODN'.repeat(10)),
      landscapeIntent:'natural-terrain-v1',
      projection:verdict==='directional'?'directional':'orthographic',
      layoutReview:{status:verdict==='mismatch'?'mismatch':verdict==='uncertain'?'uncertain':'matches',
        issues:verdict==='mismatch'||verdict==='uncertain'?['Не подтверждён обход.']:[]},
      photoReview:{status:verdict==='diagrammatic'?'diagrammatic':'photographic',
        issues:verdict==='diagrammatic'?['Схематичные очертания.']:[]}}
    const before=structuredClone(terrain)
    const review=assessMapArtwork(createMap('steppe',12),terrain)
    assert.equal(review.reviewPassed,false)
    const message=review.differences.map(issue=>issue.reason).join(' ')
    assert.ok(message)
    const status={textContent:''},accept={disabled:true,textContent:'Ожидаем проверки'}
    updateMapArtReviewStatus(status,accept,{state:'completed',message})
    assert.equal(accept.disabled,false)
    assert.equal(accept.textContent,'Принять к бою')
    assert.equal(status.textContent,message,'Manual acceptance does not disguise the negative review')
    assert.deepEqual(terrain,before)
  })
}
