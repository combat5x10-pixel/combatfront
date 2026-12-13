// Synthetic regression opponent: pins the center, commits the other half to a wing.
// Uses legal orders, normal movement, and visible targets only. Not a replay of a user battle.
import {createBrigade,tickBrigade,applyBrigadeCommand} from '../src/game/brigade/model'
import {defaultEnemyProfile} from '../src/core/enemy-ai'
import {deployTroops,fireArtillery} from '../src/core/mechanics/mechanic1/update'
import {knownForce} from '../src/core/mechanics/mechanic1/terrain-experiment'
const results=[]
for(const wing of [0,8]){
 const profile=defaultEnemyProfile();profile.levels.brigade.exam.staff.commanderDecisionMs=500
 const s=createBrigade({count:9,seed:68+wing,difficulty:'exam',officers:'ai',worldLayout:2,enemyProfile:profile})
 const seat={side:'blue' as const,sector:-1},depths=Array(9).fill(0),orders=Array(9).fill(0)
 applyBrigadeCommand(s,seat,{type:'reinforce',from:4,to:4,amount:250})
 let next=1,initial=0
 const shipments:{at:number;to:number;amount:number;kind:string}[]=[];let last=0
 for(let t=0;t<3600&&!s.winner;t++){
  tickBrigade(s,.05,new Set([`blue:${wing}`]))
  for(const c of s.convoys)if(c.side==='red'&&c.id>last){shipments.push({at:+s.time.toFixed(1),to:c.to+1,amount:c.amount,kind:c.kind})}
  last=s.sequence
  for(let i=0;i<9;i++){
   const g=s.sectors[i].game
   depths[i]=Math.max(depths[i],...g.outposts.filter(p=>p.side==='red').map(p=>p.y),...g.columns.filter(p=>p.side==='red').map(p=>p.y))
   orders[i]=(s.sectors[i] as any).bots?.red?.lastAction??0
  }
  if(s.time<next)continue;next=s.time+.8
  if(initial===0){applyBrigadeCommand(s,seat,{type:'reinforce',from:4,to:wing,amount:250});initial++;continue}
  if(initial===1){applyBrigadeCommand(s,seat,{type:'order',sector:4,kind:'attack',from:{col:4,row:15},to:{col:4,row:7},percent:75,shape:'line'});initial++;continue}
  const g=s.sectors[wing].game
  if(knownForce(g,'blue',g.redArt)&&fireArtillery(g,'blue',Math.round(g.redArt.x),Math.round(g.redArt.y)))continue
  const own=[...g.outposts.filter(p=>p.side==='blue'&&p.ready),...g.blueBases].filter(p=>p.troops>=8&&!p.withdrawalLocked).sort((a,b)=>b.troops-a.troops||a.y-b.y)
  for(const p of own){
   const seen=knownForce(g,'blue',g.redArt),x=seen?Math.round(g.redArt.x):p.x<5?0:9,y=seen?Math.round(g.redArt.y):p.y<=5?0:4
   if(deployTroops(g,p.x,p.y,x,y,'blue','lastRegen'in p?75:100))break
  }
 }
 results.push({wing:wing+1,winner:s.winner,time:+s.time.toFixed(1),enemyGun:s.sectors[wing].game.redArt.hp,activeDistricts:orders.filter(n=>n>20).length,crossedMidfield:depths.filter(d=>d>10).length,depths:depths.map(x=>+x.toFixed(1)),reserve:s.reserve.red,shipments})
}
console.log(JSON.stringify(results,null,2))
