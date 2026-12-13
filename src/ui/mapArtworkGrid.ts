import {tileInfo,type EditorMap} from '../core/maps/mapWorkshop'
import {escapeHtml} from './commandUi'

export const artworkCellRef=(i:number)=>String.fromCharCode(65+i%10)+(Math.floor(i/10)+1)
export function artworkGrid(map:EditorMap,edited:(i:number)=>boolean,heights=false) {
  return '<div class="me-art-cells" aria-label="Проверенные клетки карты">'+map.cells.map((_,index)=>{
    const tile=tileInfo(map,index),ref=artworkCellRef(index)
    return '<button type="button" data-me="art-cell" data-index="'+index+'" aria-label="'+escapeHtml(ref+' · '+tile.label+(tile.blocked?' · непроходимо':''))+'">'+
      '<span>'+ref+'</span>'+(heights?'<small class="me-art-elevation">'+Math.round(tile.elevationM)+' м</small>':'')+(tile.blocked?'<b aria-hidden="true">×</b>':'')+(edited(index)?'<i aria-hidden="true">●</i>':'')+'</button>'
  }).join('')+'</div>'
}
