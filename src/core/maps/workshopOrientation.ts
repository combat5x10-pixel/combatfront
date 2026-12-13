import {isWorkshopMapId,type MapId} from './types'

const key='combat:workshop-north-up'
let northUp=false
try {northUp=localStorage.getItem(key)==='1'} catch { /* Storage is optional. */ }

export function workshopNorthUp():boolean {return northUp}
export function setWorkshopNorthUp(value:boolean):void {
  northUp=value
  try {localStorage.setItem(key,value?'1':'0')} catch { /* Use the session setting. */ }
}
export function flipWorkshopView(mapId:MapId,side:'red'|'blue'):boolean {
  return side==='red' && !(isWorkshopMapId(mapId) && northUp)
}
