import test from 'node:test'
import assert from 'node:assert/strict'
import {applyTool,createMap} from '../src/core/maps/mapWorkshop'
import {assessMapArtwork} from '../src/core/maps/mapBlueprintCheck'
import {validArtworkTerrain,validLayoutReview,type ArtworkTerrain} from '../src/core/maps/workshopArtworkTerrain'

function observed(cells:string[]):ArtworkTerrain {
  return {schema:1,rows:Array.from({length:20},(_,row)=>cells.slice(row*10,row*10+10).join(''))}
}

function plateauPass(){
  const westernRoad=Array.from({length:18},(_,n)=>(n+1)*10+1)
  const easternRoad=Array.from({length:18},(_,n)=>(n+1)*10+8)
  const centralTrail=Array.from({length:10},(_,n)=>(n+6)*10+5)
  const cliffs=[112,113,114,116,117,122,123,124,126,127]
  const villages=[22,23,32,33,172,173]
  let map=applyTool(createMap('plateau',83),'road',[...westernRoad,...easternRoad])
  map=applyTool(map,'footpath',centralTrail)
  map=applyTool(map,'cliff',cliffs)
  map=applyTool(map,'village',villages)
  const cells=Array<string>(200).fill('ODN')
  for(const i of [...westernRoad,...easternRoad,...centralTrail])cells[i]='ODT'
  for(const i of cliffs)cells[i]='CDN'
  for(const i of villages)cells[i]='VDN'
  return {map,cells,centralTrail,cliffs}
}

test('a plateau photo with the two bypass roads, central trail and cliff band passes the advisory review',()=>{
  const {map,cells}=plateauPass()
  assert.equal(assessMapArtwork(map,{...observed(cells),layoutReview:{status:'matches',issues:[]}}).reviewPassed,true)
})

test('a mining landscape is still flagged as different from the plateau plan',()=>{
  const {map}=plateauPass()
  const wrong=Array<string>(200).fill('ODN')
  for(const i of [55,65,75,85,95,105,115,125,135,145])wrong[i]='ODT'
  for(const i of [64,65,74,75])wrong[i]='IDN'
  wrong[12]='OLN'
  const review=assessMapArtwork(map,observed(wrong))
  assert.equal(review.reviewPassed,false)
  assert.ok(review.differences.some(issue=>issue.reason==='Не найдена запланированная дорога'))
  assert.ok(review.differences.some(issue=>issue.reason==='Промышленная площадка вне проекта'))
  assert.ok(review.differences.some(issue=>issue.reason.includes('Обрыв')))
})

test('losing the central trail or replacing impassable cliffs by ordinary slopes fails the advisory review',()=>{
  for(const missing of ['trail','cliffs']){
    const {map,cells,centralTrail,cliffs}=plateauPass()
    for(const i of missing==='trail'?centralTrail:cliffs)cells[i]=missing==='trail'?'ODN':'HDN'
    assert.equal(assessMapArtwork(map,observed(cells)).reviewPassed,false,missing)
  }
})

test('one remaining corner cannot stand in for a broad designed cliff band',()=>{
  const cliffCells=Array.from({length:4},(_,row)=>Array.from({length:7},(_,col)=>(row+8)*10+col+1)).flat()
  const map=applyTool(createMap('steppe',4),'cliff',cliffCells)
  const cells=Array<string>(200).fill('ODN')
  cells[81]='CDN'
  assert.equal(assessMapArtwork(map,observed(cells)).reviewPassed,false)
})

test('manual cell edits and a project-source marker cannot override a photographic layout failure',()=>{
  const {map,cells}=plateauPass()
  const terrain:ArtworkTerrain={...observed(cells),source:'project',
    edits:{112:{layers:{passable:true}}},
    layoutReview:{status:'mismatch',issues:['Плато и центральный проход отсутствуют на снимке.']}}
  assert.equal(assessMapArtwork(map,terrain).reviewPassed,false)
  delete terrain.layoutReview
  terrain.rows=observed(Array<string>(200).fill('ODN')).rows
  assert.equal(assessMapArtwork(map,terrain).reviewPassed,false)
})

test('an uncertain image-to-plan review is not a successful quality check',()=>{
  const {map,cells}=plateauPass()
  const review=assessMapArtwork(map,{...observed(cells),layoutReview:{status:'uncertain',issues:['На снимке нельзя подтвердить обрыв.']}})
  assert.equal(review.reviewPassed,false)
  assert.ok(review.differences.some(issue=>issue.reason==='На снимке нельзя подтвердить обрыв.'))
})

test('saved layout reviews require a consistent bounded verdict',()=>{
  const terrain=observed(Array<string>(200).fill('ODN'))
  assert.equal(validArtworkTerrain({...terrain,layoutReview:{status:'matches',issues:[]}}),true)
  assert.equal(validLayoutReview({status:'matches',issues:['Дорога отсутствует']}),false)
  assert.equal(validLayoutReview({status:'uncertain',issues:[]}),false)
  assert.equal(validLayoutReview({status:'mismatch',issues:['x'.repeat(501)]}),false)
  assert.equal(validArtworkTerrain({...terrain,layoutReview:{status:'unchecked',issues:[]}}),false)
})
