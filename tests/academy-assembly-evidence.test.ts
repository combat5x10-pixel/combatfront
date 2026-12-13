import test from 'node:test'
import assert from 'node:assert/strict'
import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {deployTroops,updateGameState} from '../src/core/mechanics/mechanic1/update'
import {createSkillEvidence,observeSkill,observeSkillTransfers,skillAchievement} from '../src/game/academy/skill-evidence'
import type {Outpost} from '../src/core/mechanics/mechanic1/game-types'
const post=(id:string,x:number,y:number,troops:number):Outpost=>({id,side:'red',x,y,troops,ready:true,level:2,range:2,size:2,buildDuration:0,buildTimer:0,connected:true,withdrawalLocked:false})
function fixture(options:{single?:boolean;near?:boolean;guard?:boolean;coreTroops?:number}={}){
 const game=initGameState('red',{match:createMatchConfig('flat-v1','red',992)})
 game.match.terrainRules=undefined
 for(const p of [...game.redBases,...game.blueBases])p.troops=0
 game.redArt.x=0;game.redArt.y=0
 game.outposts=[post('core',4,options.near?8:5,options.coreTroops??(options.single?45:25)),...(options.single?[]:[post('donor',3,options.near?8:5,20)]),...(options.guard===false?[]:[post('guard',0,1,10)])]
 const e=createSkillEvidence(game,{x:4,y:10},'skill-13'),stop=observeSkillTransfers(game,e)
 const step=(until:()=>boolean,max=1500)=>{for(let i=0;i<max&&!until();i++){updateGameState(game,.05,{baseRegeneration:false});observeSkill(game,e,[],'skill-13',.05)}assert.ok(until(),'the real movement must finish')}
 const send=(id:string,x:number,y:number,percent=100)=>{
  const source=game.outposts.find(p=>p.id===id)!;assert.ok(source)
  const from={x:source.x,y:source.y};assert.ok(deployTroops(game,from.x,from.y,x,y,'red',percent))
  const column=game.columns.at(-1)!;observeSkill(game,e,[{type:'deploy',payload:{fromX:from.x,fromY:from.y,toX:x,toY:y,percentage:percent}}],'skill-13',0);return column.id
 }
 const assemble=()=>{send('donor',4,options.near?8:5);step(()=>!!game.outposts.find(p=>p.id==='core'&&p.troops>=45))}
 return {game,e,stop,step,send,assemble}
}
test('actual distinct groups assemble before advancing with retained cover; later departure does not erase the mission',()=>{
 const f=fixture();try{
  f.assemble();const id=f.send('core',4,10)
  assert.equal(f.e.assembly!.advances.length,1)
  assert.equal(f.e.assembly!.advances[0].force,45)
  f.step(()=>f.e.assembly!.completedAt!==undefined)
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,true)
  f.step(()=>f.game.outposts.some(p=>p.id===`${id}:outpost`&&p.ready))
  const next=f.send(`${id}:outpost`,4,15)
  f.step(()=>f.game.outposts.some(p=>p.id===`${next}:outpost`&&p.ready))
  assert.equal(f.e.targetForce,0)
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,true)
  assert.equal(f.game.outposts.find(p=>p.id==='guard')!.troops,10)
 }finally{f.stop()}
})
test('an unexecuted assembly order and an initially large single group cannot masquerade as learning',()=>{
 const f=fixture({single:true});try{
  observeSkill(f.game,f.e,[{type:'deploy',payload:{fromX:4,fromY:5,toX:4,toY:10,percentage:100}}],'skill-13',0)
  assert.equal(f.e.assembly!.advances.length,0)
  const id=f.send('core',4,10);f.step(()=>f.game.outposts.some(p=>p.id===`${id}:outpost`&&p.ready))
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,false)
 }finally{f.stop()}
})
test('splitting and rejoining one initial cohort is not assembly of separate forces',()=>{
 const f=fixture({single:true});try{
  const id=f.send('core',3,5,40);f.step(()=>f.game.outposts.some(p=>p.id===`${id}:outpost`&&p.ready))
  f.send(`${id}:outpost`,4,5);f.step(()=>f.game.outposts.some(p=>p.id==='core'&&p.troops>=45))
  assert.equal(f.e.assembly!.formed.core,undefined)
  const next=f.send('core',4,10);f.step(()=>f.game.outposts.some(p=>p.id===`${next}:outpost`&&p.ready))
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,false)
 }finally{f.stop()}
})
test('an assault departing beside the gun cannot count itself as retained cover',()=>{
 const f=fixture({guard:false});try{
  f.assemble();f.game.redArt.x=4;f.game.redArt.y=3
  const id=f.send('core',4,10)
  assert.equal(f.e.assembly!.advances[0].guarded,false)
  f.step(()=>f.game.outposts.some(p=>p.id===`${id}:outpost`&&p.ready))
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,false)
 }finally{f.stop()}
})
test('assembly after reaching the objective does not establish assembly before the advance',()=>{
 const f=fixture({near:true});try{
  f.assemble();assert.ok(f.e.arrivalAt!==undefined)
  const id=f.send('core',4,10);f.step(()=>f.game.outposts.some(p=>p.id===`${id}:outpost`&&p.ready))
  assert.equal(f.e.assembly!.advances.length,0)
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,false)
 }finally{f.stop()}
})
test('a group already engaged before departure does not establish pre-contact assembly',()=>{
 const f=fixture({coreTroops:30});try{
  f.assemble();f.game.outposts.push({...post('enemy',5,5,10),side:'blue'})
  const id=f.send('core',4,10,75)
  assert.ok(f.game.columns.find(c=>c.id===id)!.troops>=35)
  assert.equal(f.e.assembly!.launches[id],false)
  assert.equal(f.e.assembly!.advances.length,0)
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,false)
 }finally{f.stop()}
})
test('assembly provenance and the advancing contingent survive JSON persistence',()=>{
 const f=fixture();try{
  f.assemble();const id=f.send('core',4,10)
  const game=JSON.parse(JSON.stringify(f.game)),e=JSON.parse(JSON.stringify(f.e)),stop=observeSkillTransfers(game,e)
  try{
   f.step(()=>f.game.outposts.some(p=>p.id===`${id}:outpost`&&p.ready))
   while(game.tick<f.game.tick){updateGameState(game,.05,{baseRegeneration:false});observeSkill(game,e,[],'skill-13',.05)}
   assert.deepEqual(e,f.e);assert.equal(skillAchievement('skill-13',e,game).fulfilled,true)
  }finally{stop()}
 }finally{f.stop()}
})
test('the formed contingent can begin the real action against a screen before reaching the objective',()=>{
 const f=fixture();try{
  f.assemble();f.game.outposts.push({...post('screen',4,8,20),side:'blue'})
  f.send('core',4,10);f.step(()=>f.e.assembly!.completedAt!==undefined)
  assert.ok(f.e.assembly!.contactForce!>=12)
  assert.equal(f.e.assembly!.arrivalForce,0,'the screen physically stops the group before the objective')
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,true)
 }finally{f.stop()}
})
test('contact immediately beside the rally is not a completed advance',()=>{
 const f=fixture();try{
  f.assemble();f.game.outposts.push({...post('screen',4,6.2,20),side:'blue'})
  const id=f.send('core',4,10);f.step(()=>f.game.outposts.some(p=>p.id===`${id}:outpost`))
  assert.ok(f.game.outposts.find(p=>p.id===`${id}:outpost`)!.y<6)
  assert.equal(f.e.assembly!.completedAt,undefined)
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,false)
 }finally{f.stop()}
})
test('a different group fighting does not complete the assembled contingent mission',()=>{
 const f=fixture();try{
  f.assemble();f.game.outposts.push(post('other',8,5,20),{...post('enemy',9,5,20),side:'blue'})
  f.send('core',4,10);const began=f.game.time;f.step(()=>f.game.time>=began+.5)
  assert.ok(f.e.contactAt!==undefined,'a real unrelated contact exists')
  assert.equal(f.e.assembly!.completedAt,undefined)
  assert.equal(skillAchievement('skill-13',f.e,f.game).fulfilled,false)
 }finally{f.stop()}
})
