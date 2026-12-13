// Fold every saved frame and order in chronological replay-page order.
// The accumulator stays small even for a match lasting several hours.
import type {VisualFrame,VisualOrder} from '../src/game/academy/visual-trace'
import {commanderName,type CommanderId} from '../src/game/academy/domain'
type Side='blue'|'red'
type Point=[number,number]
export interface MatchSource {
 openingPolicies?:Partial<Record<Side,Pick<import('../src/game/tactics/domain').TacticalMemory,'side'|'planId'|'version'|'dropped'|'events'>>>;
 id:string; season:string; index:number; blue:CommanderId; red:CommanderId; finishedAt:number;
 winner:Side|'draw'; reason:string; seconds:number; ref?:string; chunks:number; expectedFrames?:number; expectedOrders?:number;
 trace?:import('../src/game/academy/visual-trace').AcademyVisualTrace; sample?:number; complete?:boolean; mapId?:string; seed?:number
}
interface Moment {kind:string;score:number;side:Side;at:number;detail:string}
export interface WatchProgress {
 error?:string;readFailures?:number;
 openingReview?:import('./scout-observation').OpeningReview;
 cursor:number; frames:number; samples:number; orders:number; movements:number; first?:number; last?:number; gaps:number;
 pendingMoments?:Moment[]; lead?:Partial<Record<Side,number>>; positions:Record<string,Point>; guns:Partial<Record<Side,{hp:number;pos:Point;hit?:number;hitPos?:Point;reportedHit?:number}>>;
 deficits:Partial<Record<Side,{size:number;at:number}>>; moments:Record<string,Moment>;
 shells:Record<string,{side:Side;target:Point;hp:number;at:number}>;
 orderTypes:Record<string,number>;lastOrder:Partial<Record<Side,VisualOrder>>; lastDeploy:Record<string,VisualOrder>;
}
export function emptyWatch():WatchProgress {
 return {cursor:0,frames:0,samples:0,orders:0,movements:0,gaps:0,positions:{},guns:{},deficits:{},moments:{},shells:{},orderTypes:{},lastOrder:{},lastDeploy:{}}
}
const sides:Side[]=['blue','red']
const time=(t:number)=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const cell=(p:Point)=>'('+Math.round(p[0])+', '+Math.round(p[1])+')'
function note(w:WatchProgress,m:Moment){
 w.pendingMoments?.push(m)
 const key=m.kind+':'+m.side
 if(!w.moments[key]||m.score>w.moments[key].score)w.moments[key]=m
}
function seeFrame(w:WatchProgress,f:VisualFrame,s:MatchSource){
 if(!Number.isFinite(f.seconds)||!Array.isArray(f.units)||w.last!==undefined&&f.seconds<=w.last)return
 const t=f.seconds,gap=w.last!==undefined&&t-w.last>Math.max(2.1,(s.sample??1)*2.1)
 if(gap){w.gaps++;w.positions={};w.guns={}}
 w.first??=t;w.last=t;w.frames++
 const positions:Record<string,Point>={}
 for(const [id,side,kind,x,y,value] of f.units){
  if(!sides.includes(side)||![x,y,value].every(Number.isFinite))continue
  const point:Point=[x,y],old=w.positions[id]
  positions[id]=point
  if(old&&(old[0]!==x||old[1]!==y))w.movements++
  if(kind==='gun'){
   const prior=w.guns[side]
   const hit=prior&&value<prior.hp&&value>0?t:prior?.hit
   const hitPos=hit===t?point:prior?.hitPos
   let reportedHit=prior?.reportedHit
   if(hitPos&&hit!==undefined&&reportedHit!==hit&&value>0&&t-hit<=30&&Math.hypot(x-hitPos[0],y-hitPos[1])>=1){
    reportedHit=hit
    note(w,{kind:'gun_move',score:78,side,at:t,detail:'после повреждения в '+time(hit)+' орудие сменило позицию и в этом кадре оставалось в строю.'})
   }
   w.guns[side]={hp:value,pos:point,hit,hitPos,reportedHit}
  }else if(kind==='unit'&&old&&value>=4&&(side==='red'?old[1]<15&&y>=15:old[1]>4&&y<=4)){
   note(w,{kind:'rear',side,score:50+Math.min(22,Math.floor(value/3)),at:t,detail:'группа численностью '+Math.floor(value)+' вышла в тыл противника у клетки '+cell(point)+'.'})
  }
 }
 w.positions=positions
 if(Array.isArray(f.shells)){
  const outstanding:WatchProgress['shells']={}
  for(const shell of f.shells){
   const side=shell.side==='blue'?'red':'blue',gun=w.guns[side],previous=w.shells[shell.id]
   if(previous&&!gap){outstanding[shell.id]=previous;continue}
   if(gun&&gun.hp>0&&Math.hypot(shell.tx-gun.pos[0],shell.ty-gun.pos[1])<.6)
    outstanding[shell.id]={side,target:[shell.tx,shell.ty],hp:gun.hp,at:t}
  }
  if(!gap)for(const [id,shot] of Object.entries(w.shells)){
   if(f.shells.some(shell=>shell.id===id))continue
   const gun=w.guns[shot.side]
   if(gun&&gun.hp>=shot.hp&&Math.hypot(gun.pos[0]-shot.target[0],gun.pos[1]-shot.target[1])>=1)
    note(w,{kind:'gun_escape',score:99,side:shot.side,at:shot.at,detail:'в '+time(shot.at)+' держал орудие в клетке '+cell(shot.target)+', куда уже летел снаряд. К '+time(t)+' снаряд исчез из записи, а орудие было в '+cell(gun.pos)+' с прежней прочностью.'})
  }
  w.shells=outstanding
 }
 const strength=f.strength
 if(!strength||!Number.isFinite(strength.blue)||!Number.isFinite(strength.red))return
 for(const side of sides){
  const delta=strength[side]-strength[side==='red'?'blue':'red'],worst=w.deficits[side]
  if(delta<0&&(!worst||-delta>worst.size))w.deficits[side]={size:-delta,at:t}
  if(delta>=6&&(w.lead?.[side]??0)<6&&worst&&worst.size>=12)note(w,{kind:'reversal',score:85+Math.min(10,worst.size/10),side,at:t,detail:'в '+time(worst.at)+' уступал на '+worst.size+' бойцов, а к '+time(t)+' вышел вперёд на '+delta+'.'})
  w.lead??={}
  w.lead[side]=delta
 }
}
function seeOrder(w:WatchProgress,o:VisualOrder){
 if(!sides.includes(o.side)||!Number.isFinite(o.seconds)||!Array.isArray(o.from)||!Array.isArray(o.to))return
 w.orders++
 w.orderTypes[o.type]=(w.orderTypes[o.type]??0)+1
 w.lastOrder[o.side]=o
 if(o.type!=='deploy')return
 const key=o.side+':'+o.from.join(','),prior=w.lastDeploy[key]
 if(prior&&o.seconds>=prior.seconds&&o.seconds-prior.seconds<=2&&Math.hypot(o.to[0]-prior.to[0],o.to[1]-prior.to[1])>=4){
  note(w,{kind:'orders',score:60,side:o.side,at:o.seconds,detail:'за '+Math.round((o.seconds-prior.seconds)*10)/10+' с из клетки '+cell(o.from)+' отданы два приказа на выдвижение с разными целями: '+cell(prior.to)+' и '+cell(o.to)+'.'})
 }
 w.lastDeploy[key]=o
}
export function scanStoryPage(w:WatchProgress,block:{frames?:VisualFrame[];orders?:VisualOrder[]},s:MatchSource){
 w.samples+=block.frames?.length??0
 for(const f of block.frames??[])seeFrame(w,f,s)
 for(const o of block.orders??[])seeOrder(w,o)
 w.cursor++
}
export function finishStory(s:MatchSource,w:WatchProgress){
 const winner=s.winner==='blue'||s.winner==='red'?s.winner:null
 const name=(side:Side)=>String(s[side])==='player'?'Игрок':commanderName(s[side])
 const deficit=winner?w.deficits[winner]:undefined
 if(winner&&deficit&&deficit.size>=15)note(w,{kind:'comeback',score:97,side:winner,at:deficit.at,detail:'в '+time(deficit.at)+' уступал по численности на поле на '+deficit.size+' бойцов, но в '+time(s.seconds)+' выиграл '+(s.reason==='captured'?'захватом орудия.':s.reason==='destroyed'?'уничтожением орудия.':'матч.')})
 const moments=Object.values(w.moments).sort((a,b)=>b.score-a.score||a.at-b.at)
 const chosen=moments[0]
 const outcome=winner?name(winner)+(s.reason==='captured'?' захватил орудие противника':s.reason==='destroyed'?' уничтожил орудие противника':' выиграл')+' на '+time(s.seconds)+'.':'Оба орудия потеряны на '+time(s.seconds)+'.'
 const detailed=w.frames>0
 const complete=detailed&&(s.expectedFrames===undefined||w.samples===s.expectedFrames)&&s.complete===true&&!w.gaps&&(w.first??Infinity)<=Math.max(1,s.sample??1)&&Math.abs((w.last??0)-s.seconds)<=Math.max(1,s.sample??1)&&(s.expectedOrders===undefined||s.expectedOrders===w.orders)
 const headline=chosen?name(chosen.side)+' '+chosen.detail:outcome
 return {id:s.id,season:s.season,index:s.index,blue:s.blue,red:s.red,finishedAt:s.finishedAt,ref:s.ref,
  title:'Матч '+(s.index+1)+' · '+name('blue')+' — '+name('red'),headline,outcome,at:chosen?.at??s.seconds,
  score:chosen?.score??0,kind:chosen?.kind??'result',moments:moments.map(m=>({...m,commander:name(m.side)})),coverage:{complete,frames:w.frames,orders:w.orders,movements:w.movements,orderTypes:w.orderTypes,gaps:w.gaps,first:w.first,last:w.last}}
}
