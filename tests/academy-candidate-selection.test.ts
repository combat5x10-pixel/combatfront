import test from 'node:test'
import assert from 'node:assert/strict'
import {enemyDefaults} from '../src/core/enemy-ai'
import {lessonCandidates} from '../src/game/academy/training'
import {selectTrainingCandidate} from '../server/institution-assignments'
import {tuningFingerprint} from '../src/game/academy/domain'

test('selection advances past a fully locked approach without modifying explicit settings',()=>{
 const base=enemyDefaults('basic'),snapshot=structuredClone(base),locked=['flankDefense','rearDefense']
 const chosen=selectTrainingCandidate('flank',base,locked)
 assert.ok(chosen)
 assert.equal(chosen.index,1)
 assert.equal(chosen.label,lessonCandidates('flank',base)[1].label)
 assert.deepEqual(chosen.patch,{coordination:Math.min(100,base.coordination+25)})
 assert.deepEqual(base,snapshot)
 assert.deepEqual(locked,['flankDefense','rearDefense'])
 assert.notEqual({...base,...chosen.patch}.coordination,base.coordination)
 assert.equal({...base,...chosen.patch}.flankDefense,base.flankDefense)
 assert.equal({...base,...chosen.patch}.rearDefense,base.rearDefense)
})

test('exhausted alternatives return no candidate instead of a fabricated or locked change',()=>{
 const base=enemyDefaults('basic')
 const locked=Array.from(new Set(lessonCandidates('rear',base).flatMap(c=>Object.keys(c.patch))))
 assert.equal(selectTrainingCandidate('rear',base,locked),undefined)
 assert.equal(selectTrainingCandidate('rear',base,[],lessonCandidates('rear',base).length),undefined)
 assert.equal(selectTrainingCandidate('rear',base,[],-1),undefined)
 assert.equal(selectTrainingCandidate('rear',base,[],NaN),undefined)
})

test('retry skips effective duplicates introduced by protected fields',()=>{
 const base={...enemyDefaults('basic'),artilleryEarlyMove:0}
 const locked=['rearDefense','caution','reservePercent','aggression']
 assert.deepEqual(selectTrainingCandidate('rear',base,locked),{index:0,label:lessonCandidates('rear',base)[0].label,patch:{artilleryEarlyMove:1}})
 assert.equal(selectTrainingCandidate('rear',base,locked,1),undefined)
 // A different permitted action remains available on a later retry.
 const next=selectTrainingCandidate('flank',base,['flankDefense','rearDefense'],2)
 assert.equal(next?.index,2)
 assert.ok(next?.patch.reservePercent!==undefined||next?.patch.caution!==undefined)
})

test('an identical copied skill map is skipped regardless of key order and the next real variant is selected',()=>{
 const maps=[{'skill-01':1,'skill-14':2},{'skill-14':2,'skill-01':1}]
 const fingerprints=maps.map(academySkills=>tuningFingerprint({...enemyDefaults('exam'),academySkills}))
 assert.equal(fingerprints[0],fingerprints[1])
 for(const academySkills of maps){
  const base={...enemyDefaults('exam'),academySkills},snapshot=structuredClone(base)
  const unchanged=lessonCandidates('skill-01',base)[0]
  assert.notEqual(unchanged.patch.academySkills,base.academySkills,'candidate construction allocates a new map')
  assert.equal(tuningFingerprint({...base,...unchanged.patch}),tuningFingerprint(base))
  const next=selectTrainingCandidate('skill-01',base,[])
  assert.equal(next?.index,1)
  assert.deepEqual(next?.patch.academySkills,{'skill-01':2,'skill-14':2})
  assert.notEqual(tuningFingerprint({...base,...next!.patch}),tuningFingerprint(base))
  assert.deepEqual(base,snapshot,'selecting a candidate cannot overwrite the installed skill')
 }
})

test('an installed skill variant is skipped while distinct numeric alternatives remain bounded',()=>{
 const base={...enemyDefaults('exam'),academySkills:{'skill-01':3}}
 const next=selectTrainingCandidate('skill-01',base,[],2)!
 assert.ok(next.index>2,'the installed third skill variant cannot be retried')
 assert.notEqual(tuningFingerprint({...base,...next.patch}),tuningFingerprint(base),'numeric exploration must change actual behavior')
 const variants=lessonCandidates('skill-01',base)
 const exhausted=variants.map(v=>tuningFingerprint({...base,...v.patch}))
 assert.equal(selectTrainingCandidate('skill-01',base,[],0,undefined,exhausted),undefined)
 const locked=[...new Set(variants.flatMap(v=>Object.keys(v.patch)))]
 assert.equal(selectTrainingCandidate('skill-01',base,locked),undefined)
})
