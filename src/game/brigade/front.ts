import type {GridCell,Side} from '../../core/types'
import {rearAnchor,tacticalToWorld,worldToTactical,projectWorld,unprojectWorld,type WorldPoint} from './world'
export const FRONT_SPLIT=.54
/** Screen row and canonical district index are distinct for the red view. */
export const frontRowIndex=(index:number,count:number,side:Side)=>side==='red'?count-1-index:index
export function sectorToFront(index:number,count:number,side:Side,p:{x:number;y:number},w:number,h:number){return projectWorld(tacticalToWorld(index,p.x,p.y,count),count,w,h,side)}
export function frontToSector(index:number,count:number,side:Side,p:WorldPoint,w:number,h:number):GridCell{return worldToTactical(index,unprojectWorld(p,count,w,h,side),count)}
export function worldToFront(p:WorldPoint,count:number,w:number,h:number,side:Side='blue'){return projectWorld(p,count,w,h,side)}
export function rearPoint(index:number,count:number,w:number,h:number,side:Side='blue',layout:1|2=1){return worldToFront(rearAnchor(index,count,side,layout),count,w,h,side)}
export function frontGeometry(count:number,w:number,h:number,side:Side='blue'){
 const y=(9-count)/18,a=projectWorld({x:.54,y},count,w,h,side),b=projectWorld({x:1,y:y+count/9},count,w,h,side)
 return {left:Math.min(a.x,b.x),right:Math.max(a.x,b.x),top:Math.min(a.y,b.y),bottom:Math.max(a.y,b.y),height:Math.abs(b.y-a.y)}
}
