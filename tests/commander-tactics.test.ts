import {emergencyScreenAction} from '../src/game/brigade/operations'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createBrigade} from '../src/game/brigade/model'
import {defenseAssignments,tickBattalion} from '../src/game/brigade/battalion-ai'
import {tacticalApproach} from '../src/game/brigade/tactical-approach'
import {enemyDefaults,enemyTuning,defaultEnemyProfile} from '../src/core/enemy-ai'
import {applyEnemyChanges,normalizeEnemySettings,validEnemySettings} from '../server/enemy-advisor.mjs'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
const post=(id:string,side:'blue'|'red',x:number,y:number,troops:number):Outpost=>({id,side,x,y,troops,range:3,fireAcc:0,ready:true,buildTimer:0,lastRegen:0} as Outpost)
const sector=()=>{const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai'});s.sectors[4].game=initGameState('blue',{match:createMatchConfig('flat-v1','blue',68)});return s.sectors[4]}
const tuning={...enemyDefaults('exam'),flankDefense:0,rearDefense:0}

test('friendly flank/rear priorities redistribute the same defensive contingent into legal positions',()=>{
 const sec=sector(),low=defenseAssignments(sec,'blue',new Set(),tuning),high=defenseAssignments(sec,'blue',new Set(),{...tuning,flankDefense:100,rearDefense:100})
 assert.equal(low.filter(p=>p.cell.col<=1||p.cell.col>=8).length,0)
 assert.ok(high.filter(p=>p.cell.col<=1||p.cell.col>=8).reduce((n,p)=>n+p.troops,0)>0)
 const total=(a:typeof low)=>a.reduce((n,p)=>n+p.troops,0)
 assert.equal(total(high),total(low))
 const gun=sec.game.blueArt;assert.ok(high.some(p=>Math.abs(p.cell.col-gun.x)+Math.abs(p.cell.row-gun.y)===1))
 assert.ok(high.every(p=>p.cell.row>=10&&p.troops>0&&Number.isInteger(p.troops)))
})
test('delegated tactical depth and caution choose a bypass around visible pressure without changing the goal',()=>{
 const g=sector().game,source={x:4,y:15},target={col:4,row:6}
 const straight=tacticalApproach(g,'blue',source,target,100,{...tuning,tacticalDepth:1})!,screen=straight.path[Math.floor(straight.path.length/2)]
 g.outposts.push(post('scout','blue',screen.col-1,screen.row,7),post('screen','red',screen.col,screen.row,50))
 const direct=tacticalApproach(g,'blue',source,target,100,{...tuning,tacticalDepth:1,flank:0,caution:10,concentration:100,recon:0,coordination:0})!
 const bypass=tacticalApproach(g,'blue',source,target,100,{...tuning,tacticalDepth:4,flank:100,caution:90,concentration:220,recon:0,coordination:0})!
 assert.ok(direct.path.some(p=>p.col===screen.col&&p.row===screen.row))
 assert.ok(bypass.path.every(p=>Math.hypot(p.col-screen.col,p.row-screen.row)>1))
 assert.deepEqual(bypass.path.at(-1),target)
 g.outposts.push(post('unseen','red',9,1,900))
 const hidden=tacticalApproach(g,'blue',source,target,100,{...tuning,tacticalDepth:4,flank:100,caution:90,concentration:220,recon:0,coordination:0})!
 assert.deepEqual(hidden.path,bypass.path)
 // If every alternative is blocked, the available direct order remains executable.
 const corridor=new Set<string>();for(let row=0;row<20;row++)for(let col=0;col<10;col++)if(!direct.path.some(p=>p.col===col&&p.row===row))corridor.add(`${col},${row}`)
 assert.deepEqual(tacticalApproach(g,'blue',source,target,100,{...tuning,tacticalDepth:4},corridor)!.path,tacticalApproach(g,'blue',source,target,100,{...tuning,tacticalDepth:1},corridor)!.path)
})
test('mutable operational reserve never overwrites an autonomous enemy personal instruction',()=>{
 const profile=defaultEnemyProfile();profile.levels.brigade.exam.officers['4']={reservePercent:45}
 const s=createBrigade({count:9,seed:68,difficulty:'exam',officers:'ai',enemyProfile:profile}),sec=s.sectors[4]
 sec.doctrine??={};sec.doctrine.red={reservePercent:10,attackPercent:75};sec.game.time=1
 tickBattalion(s,4,'red');assert.equal((sec as any).bots.red.tuning.reservePercent,45)
})
test('exact enemy values survive experience and JSON storage while unassigned fields still learn',()=>{
 const selection={mode:'brigade',difficulty:'tactical',officer:-1},p=defaultEnemyProfile()
 const result=applyEnemyChanges(p,[{...selection,field:'rearDefense',value:0,all:true},{...selection,field:'caution',value:10,all:true},{...selection,field:'concentration',value:100,all:true}],selection)
 const profile=normalizeEnemySettings(JSON.parse(JSON.stringify(result.profile)))
 assert.ok(validEnemySettings(profile));profile.memory={brigade:{revision:1,mode:'brigade',faction:'enemy',officers:{staff:{battles:3,wins:0,losses:3,unknown:0,pressure:{rear:3,flank:3,concentration:3,recon:3},recent:[]}}}}
 const actual=enemyTuning(profile,'brigade','tactical')
 assert.equal(actual.rearDefense,0);assert.equal(actual.caution,10);assert.equal(actual.concentration,100)
 assert.ok(actual.recon>p.levels.brigade.tactical.staff.recon)
 const same=applyEnemyChanges(p,[{...selection,field:'rearDefense',value:p.levels.brigade.tactical.staff.rearDefense}],selection)
 assert.equal(same.accepted.length,1)
 assert.equal(applyEnemyChanges(same.profile,[{...selection,field:'rearDefense',value:p.levels.brigade.tactical.staff.rearDefense}],selection).accepted.length,0)
 const reset=applyEnemyChanges(same.profile,[{...selection,action:'reset',all:true}],selection)
 assert.deepEqual(reset.profile,p)
 const malformed=structuredClone(result.profile);malformed.levels.brigade.tactical.explicit.staff.push('unknown')
 assert.equal(validEnemySettings(malformed),false)
})

test('high rear priority never strips a small frontline group for an ordinary midfield contact',()=>{
 const sec=sector(),g=sec.game;[...g.blueBases,...g.redBases].forEach(b=>b.troops=0)
 g.outposts.push(post('assigned-scout','blue',4,12,7),post('front-contact','red',4,11,50))
 assert.equal(emergencyScreenAction(sec,'blue',new Set(),{...tuning,rearDefense:100}),null)
 assert.equal(g.outposts[0].troops,7);assert.equal(g.columns.length,0)
})
