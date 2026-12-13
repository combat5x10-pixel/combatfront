import type {MapId} from '../core/maps/types'
import {getCellBriefing} from '../core/maps/cellBriefing'
import {getMapCell} from '../core/maps/terrain'
import {fieldTraversal,FIELD_SPEED} from '../core/mechanics/mechanic1/terrain-experiment'

/** Map study uses the same movement and concealment rules as new battles. */
export function fieldCellBriefing(col:number,row:number,map:MapId='ravines-v1'){
  const base=getCellBriefing(map,col,row),cell=getMapCell(map,col,row)
  const approaches=[{col:col-1,row},{col:col+1,row},{col,row:row-1},{col,row:row+1}]
    .filter(p=>p.col>=0&&p.col<10&&p.row>=0&&p.row<20&&getMapCell(map,p.col,p.row).layers.passable)
  const seconds=(troops:number)=>approaches.map(p=>fieldTraversal(map,p,{col,row},troops)).filter(t=>t.passable).map(t=>1/(FIELD_SPEED*t.speedMultiplier))
  const interval=(values:number[])=>values.length?`${Math.min(...values).toFixed(1)}–${Math.max(...values).toFixed(1)} с на вход из соседней клетки`:'Входов нет'
  const normal=interval(seconds(20)),small=interval(seconds(7))
  return {...base,normal,rows:base.rows.filter(r=>!['Движение','Обзор','Радиогоризонт'].includes(r.label)).concat([
    {label:'Группа 20',value:normal},{label:'Группа 7',value:small},
    {label:'Маскировка',value:cell.layers.concealment==='strong'?'Сильная':cell.layers.concealment==='light'?'Частичная':'Слабая'},
    {label:'Обнаружение',value:'Группа до 7 скрыта в укрытии до входа противника в её квадрат. На открытом месте видна по обычным правилам.'},
    {label:'Обзор',value:'Прежний обзор и отображение противника. Маскировка не уменьшает обзор самой группы.'},

  ]),note:'Время игровое, без остановок на бой; это не скорость в км/ч. Обычный темп сохранён. Дополнительное замедление только в густом лесу, руинах, заболоченных участках и оврагах; малым группам проходить их легче.'}
}
