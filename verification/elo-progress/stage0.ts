/* Stage 0: does the old learning make commanders stronger at all?
 * 50 pairs: the policy of a month ago against the current one, same seeds, same
 * maps, same opponents, both sides. Output: performance Elo and score per policy.
 *
 * Input JSON (export from the owner account, see docs/academy-elo-progress.md):
 *   {"before":{"enemy:4":EnemyTuning,...},"after":{"enemy:4":EnemyTuning,...}}
 * Build and run from the project root:
 *   node_modules/.bin/esbuild verification/elo-progress/stage0.ts --bundle --platform=node --format=esm --loader:.png=empty --loader:.webp=empty --outfile=/tmp/combat-stage0.mjs
 *   node /tmp/combat-stage0.mjs policies.json result.json [pairs=50]
 */
import {readFileSync,writeFileSync} from 'node:fs'
import {deterministicHash} from '../../src/core/deterministic'
import {enemyDefaults,type EnemyTuning} from '../../src/core/enemy-ai'
import {startTournamentBout,advanceTournamentBout} from '../../src/game/academy/benchmarks'
import {ACADEMY_DIFFICULTY,ACADEMY_RULES} from '../../src/game/academy/domain'
import {boutScore,freezeLadder,performanceRating,LADDER_IDS} from '../../src/game/academy/elo'
import {HOLDOUT_MAPS,TRAINING_MAPS,VALIDATION_MAPS} from '../../src/game/academy/map-tiers'

const [input,output='stage0-result.json',pairsArg='50']=process.argv.slice(2)
if(!input)throw new Error('usage: stage0 policies.json [result.json] [pairs]')
const policies=JSON.parse(readFileSync(input,'utf8')) as {before:Record<string,EnemyTuning>;after:Record<string,EnemyTuning>}
const commanders=Object.keys(policies.after).filter(id=>policies.before[id]).sort()
if(!commanders.length)throw new Error('no commander present in both before and after')
const maps=[...TRAINING_MAPS,...VALIDATION_MAPS,...HOLDOUT_MAPS],pairs=Math.max(1,Number(pairsArg)|0)
const ladder=freezeLadder(ACADEMY_RULES,enemyDefaults(ACADEMY_DIFFICULTY))
const play=(policy:EnemyTuning,opponent:EnemyTuning,mapId:typeof maps[number],seed:number,side:'blue'|'red')=>{
 let cp=startTournamentBout({index:0,pair:0,leg:0,seed,mapId,blue:'friendly:0',red:'enemy:0'},{'friendly:0':side==='blue'?policy:opponent,'enemy:0':side==='red'?policy:opponent} as any,ACADEMY_DIFFICULTY,2)
 for(;;){const step=advanceTournamentBout(cp,20000,600000);cp=step.checkpoint;if(step.result)return {score:boutScore(step.result.winner,side),seconds:step.result.seconds,endReason:step.result.endReason}}
}
const rows=[],started=Date.now()
for(let i=0;i<pairs;i++){
 const commander=commanders[i%commanders.length],opponent=ladder.opponents[i%LADDER_IDS.length],mapId=maps[i%maps.length],side=i%2?'blue' as const:'red' as const,seed=deterministicHash(0x57a0,i)
 const before=play(policies.before[commander],opponent.policy,mapId,seed,side),after=play(policies.after[commander],opponent.policy,mapId,seed,side)
 rows.push({i,commander,opponent:opponent.id,mapId,side,seed,before,after})
 console.log(`${i+1}/${pairs} ${commander} vs ${opponent.id} on ${mapId}: ${before.score} -> ${after.score}`)
}
const elo=(key:'before'|'after')=>performanceRating(rows.map(r=>({opponent:1500,score:r[key].score})))
const result={rulesVersion:ACADEMY_RULES,pairs,commanders,maps,elo:{before:elo('before'),after:elo('after'),gain:elo('after')-elo('before')},score:{before:rows.reduce((n,r)=>n+r.before.score,0)/pairs,after:rows.reduce((n,r)=>n+r.after.score,0)/pairs},improved:rows.filter(r=>r.after.score>r.before.score).length,worse:rows.filter(r=>r.after.score<r.before.score).length,elapsedMs:Date.now()-started,rows}
writeFileSync(output,JSON.stringify(result,null,1))
console.log(JSON.stringify({elo:result.elo,score:result.score,improved:result.improved,worse:result.worse}))
