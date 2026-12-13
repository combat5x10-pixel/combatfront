import type { Side } from '../../core/types'
import {frontSideColors} from './front-colors'
import type { BrigadeState } from './model'
import { convoyPoint } from './logistics'
export interface ReserveIntel {stage:0|1|2|3|4|5;direction:'rear'|'north'|'south';amount:number;label:string}
export const reserveIntelRadius=(amount:number)=>amount>=250?14:amount>=100?11:8
/** Each physical convoy belongs to its CURRENT district, never its future destination.
 * Aggregate by activity, so waiting troops cannot mask a passing column. Max three circles. */
export function reserveIntel(s:BrigadeState,index:number,viewer:Side):ReserveIntel[]{
 const enemy:Side=viewer==='blue'?'red':'blue',count=s.config.count
 const groups={moving:0,waiting:Math.max(0,s.reserve[enemy][index]??0),entering:0}
 for(const c of s.convoys){
  if(c.side!==enemy||c.amount<=0||!c.route?.length)continue
  const p=convoyPoint(c),current=Math.floor(p.y*9)-(9-count)/2
  if(current!==index)continue
  // The existing operational scout abstraction covers roads along the enemy rear.
  // No future transfer order is exposed before troops physically depart.
  if(c.paused)groups.waiting+=c.amount
  else if((c.kind==='reinforce'&&c.to===index&&(enemy==='red'?p.x<=1:p.x>=.54))||(c.kind==='neighbor'&&c.to===index))groups.entering+=c.amount
  else groups.moving+=c.amount
 }
 const result:ReserveIntel[]=[]
 if(groups.moving>0)result.push({stage:1,direction:'rear',amount:groups.moving,label:'Резервы в движении'})
 if(groups.waiting>0)result.push({stage:2,direction:'rear',amount:groups.waiting,label:'Резервы сосредоточены'})
 if(groups.entering>0)result.push({stage:groups.entering>=250?5:groups.entering>=100?4:3,direction:'rear',amount:groups.entering,label:'Ввод резервов'})
 return result.length?result:[{stage:0,direction:'rear',amount:0,label:'Резервы рядом не замечены'}]
}
export function drawReserveIntel(ctx:CanvasRenderingContext2D,x:number,y:number,stage:ReserveIntel['stage'],amount=stage===5?250:stage===4?100:0,seconds=0,side:Side='red'):void{
 const radius=reserveIntelRadius(amount),angle=-Math.PI/2+(stage===1?seconds*Math.PI*.8:0)
 ctx.save();ctx.fillStyle='#08161bf2';ctx.beginPath();ctx.arc(x,y,radius+2,0,2*Math.PI);ctx.fill()
 if(stage){const share=stage===1?.25:stage===2?.5:1;ctx.fillStyle=frontSideColors[side].intel;ctx.beginPath();ctx.moveTo(x,y);ctx.arc(x,y,radius,angle,angle+Math.PI*2*share);ctx.closePath();ctx.fill()}
 ctx.strokeStyle=frontSideColors[side].intelEdge;ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.stroke();ctx.restore()
}
