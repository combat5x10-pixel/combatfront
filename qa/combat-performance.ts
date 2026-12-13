import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {renderGameState,releaseBattlefieldLayers,calcVisibleCells} from '../src/core/mechanics/mechanic1/render'
import {updateGameState} from '../src/core/mechanics/mechanic1/update'
import type {GameState} from '../src/core/mechanics/mechanic1/game-types'
if(location.hostname!=='terminal.local'&&location.hostname!=='localhost')throw Error('Local QA only')
function sample():GameState{
 const s=initGameState('blue',{match:createMatchConfig('ravines-v1','blue',729)})
 for(let y=4;y<16;y++)for(let x=0;x<10;x+=2)s.outposts.push({id:`p:${x}:${y}`,side:y<10?'red':'blue',x,y,troops:7,ready:true,range:1,size:1,level:1,buildTimer:0,buildDuration:0,connected:true,withdrawalLocked:false})
 return s
}
const ctx=document.querySelector('canvas')!.getContext('2d')!,result=document.querySelector('#result')!
const bench=(n:number,f:(i:number)=>void)=>{const a=[];for(let i=0;i<n;i++){const t=performance.now();f(i);a.push(performance.now()-t)}a.sort((x,y)=>x-y);return {meanMs:+(a.reduce((x,y)=>x+y,0)/n).toFixed(3),p95Ms:+a[Math.floor(n*.95)].toFixed(3)}}
document.querySelector<HTMLButtonElement>('#run')!.onclick=async()=>{
 result.textContent='Измерение…';await new Promise(requestAnimationFrame)
 releaseBattlefieldLayers();const s=sample();renderGameState(ctx,s,540,1080,{revealAll:true})
 const replay=bench(120,i=>renderGameState(ctx,{...s,time:i/60},540,1080,{revealAll:true}))
 const live=bench(120,i=>{s.time=i/60;renderGameState(ctx,s,540,1080)})
 const engine=bench(100,()=>updateGameState(s,.05,{baseRegeneration:false,artilleryObjective:false}))
 const visibility=bench(120,i=>{s.outposts[0].x=2+(i%2)*.01;calcVisibleCells(s)})
 result.textContent=JSON.stringify({replay,live,engine,visibility,units:60},null,2)
}
