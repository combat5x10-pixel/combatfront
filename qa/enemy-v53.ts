import {createMatchConfig} from '../src/core/match'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {updateGameState,deployTroops,canSideObserveCell,fireArtillery} from '../src/core/mechanics/mechanic1/update'
import {createBotCtx,updateBot} from '../src/core/mechanics/mechanic1/bot'

// A reproducible two-flank player: one ordinary order every 0.8 simulated seconds.
// It uses only legal movement and visible gun positions, no extra troops or damage.
const results=[]
for(const map of ['flat-v1','valley-v1','ravines-v1','mining-v1','floodplain-v1'])for(const strategy of ['idle','flanks']){
 const g=initGameState('blue',{match:createMatchConfig(map,'blue',731)}),bot=createBotCtx('exam')
 let next=.8,orders=0,firstRaid:number|undefined,maxDepth=0
 for(let tick=0;tick<3600&&g.phase==='playing';tick++){
  updateGameState(g,.05);orders+=updateBot(g,bot).length
  maxDepth=Math.max(maxDepth,...g.outposts.filter(p=>p.side==='red').map(p=>p.y))
  if(strategy!=='flanks'||g.time<next)continue
  next=g.time+.8
  if(g.redArt.visible&&fireArtillery(g,'blue',Math.round(g.redArt.x),Math.round(g.redArt.y)))continue
  const own=[...g.outposts.filter(p=>p.side==='blue'&&p.ready),...g.blueBases].filter(p=>p.troops>=8&&!p.withdrawalLocked).sort((a,b)=>a.y-b.y||b.troops-a.troops)
  for(const p of own){
   const lane=p.x<5?0:9
   let x=lane,y=3
   if(p.y<=5){y=0;if(g.redArt.visible&&canSideObserveCell(g,'blue',g.redArt.x,g.redArt.y)){x=Math.round(g.redArt.x);y=Math.round(g.redArt.y)}else if(p.y===0)x=lane===0?9:0}
   if(deployTroops(g,p.x,p.y,x,y,'blue','lastRegen'in p?75:100)){if(p.y<7)firstRaid??=g.time;break}
  }
 }
 results.push({map,strategy,winner:g.winner,seconds:+g.time.toFixed(2),redGun:g.redArt.hp,blueLoss:g.stats.casualties.blue,redLoss:g.stats.casualties.red,orders,maxDepth,firstRaid})
}
console.log(JSON.stringify(results,null,2))
