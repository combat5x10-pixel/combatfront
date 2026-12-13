import test from 'node:test'
import assert from 'node:assert/strict'
import {emptyAcademy} from '../src/game/academy/domain'
import {createTournament,tournamentFixtures,playerFixture} from '../src/game/academy/benchmarks'
import {teachingAllowance,academyWorkStatus} from '../server/academy'

const NOW=Date.UTC(2026,9,21,20),day=Math.floor(NOW/86400000)
function fixture(){
 const state=emptyAcademy();state.computeBudget={day,used:228}
 const season=createTournament('exam',42,4);season.status='running';season.completed=3;season.nextMatchAt=NOW+900000
 state.tournaments=[season]
 state.jobs=[{id:'active-proof',commander:'friendly:0',lessonId:'lesson',difficulty:'exam',state:'pending',at:NOW,leaseUntil:0}]
 return {state,season}
}
test('training can complete proofs instead of reserving all hypothetical championship matches',()=>{
 const {state,season}=fixture()
 assert.equal(teachingAllowance(state,NOW),92)
 season.checkpoint={} as any
 assert.equal(teachingAllowance(state,NOW),92,'ongoing match was already charged')
 assert.equal(teachingAllowance(state,NOW+86400000),320,'new day restores the real budget')
 delete season.checkpoint
 assert.equal(teachingAllowance(state,NOW+86400000),320,'championship owns its scheduling independently')
})
test('waiting for the player and finished seasons do not reserve teaching credits',()=>{
 const {state,season}=fixture()
 season.completed=tournamentFixtures(season.seedOffset,season.suiteVersion).findIndex(playerFixture)
 assert.ok(season.completed>=0);assert.equal(teachingAllowance(state,NOW),92)
 season.status='done';assert.equal(teachingAllowance(state,NOW),92)
})
test('exhausted teaching is reported before generic time-budget activity',()=>{
 const {state,season}=fixture();state.computeBudget!.used=320
 assert.equal(academyWorkStatus(state,NOW,true).reason,'daily_budget','future match cannot imply active teaching')
 season.nextMatchAt=NOW
 assert.equal(academyWorkStatus(state,NOW).reason,'working','reserved credit can launch the due match')
 state.computeBudget!.used=320
 assert.equal(academyWorkStatus(state,NOW).reason,'working','due championship is independent of teaching exhaustion')
 season.checkpoint={} as any
 assert.equal(academyWorkStatus(state,NOW).reason,'working','already charged battle remains resumable')
})
test('reserved teaching work and saved result finalize even at the daily limit',()=>{
 const {state}=fixture();state.computeBudget!.used=320
 state.jobs[0].checkpoint={workCredits:1} as any
 assert.equal(academyWorkStatus(state,NOW).reason,'working')
 state.jobs[0].checkpoint={active:{}} as any
 assert.equal(academyWorkStatus(state,NOW).reason,'working')
 state.jobs[0].checkpoint={result:{}} as any
 assert.equal(academyWorkStatus(state,NOW).reason,'working')
})
test('a live worker lease is not evidence that the daily teaching allowance ran out',()=>{
 const {state}=fixture()
 state.jobs[0].state='running';state.jobs[0].leaseUntil=NOW+5000
 assert.equal(academyWorkStatus(state,NOW).reason,'working')
})
