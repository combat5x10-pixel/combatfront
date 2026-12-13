import {tileInfo, type EditorMap} from './mapWorkshop'
import {itemById} from './workshopCatalog'
import type {ArtworkTerrain} from './workshopArtworkTerrain'

/** An exact index of the drawn material. Gameplay still uses the full original
 * recipe, including the distinct properties of a ford, bridge or viaduct. */
export function projectArtworkTerrain(map:EditorMap, edits?:ArtworkTerrain['edits']):ArtworkTerrain {
  const rows:string[]=[]
  for(let i=0;i<map.cells.length;i++){
    const {cell,infrastructure,underlay}=tileInfo(map,i)
    const {structures,vegetation,water,road}=cell.layers
    const relief=cell.visual?.relief
    let cover='O'
    if(structures==='industrial')cover='I'
    else if(structures!=='none')cover='V'
    else if(vegetation==='forest')cover='F'
    else if(water==='wetland')cover='M'
    else if(vegetation==='sparse')cover='S'
    else if(relief==='gully'||relief==='pit')cover='G'
    else if(map.cells[i].feature==='cliff')cover='C'
    else if(relief==='ridge'||relief==='slope'||relief==='spoil-tip')cover='H'
    else if(underlay==='field')cover='A'
    const hydro=water==='river'?'R':water==='pond'?'L':'D'
    const works=infrastructure?itemById.get(infrastructure):undefined
    const route=works?.visual==='bridge'?'X':road==='road'||works?.linear?'T':'N'
    if(i%10===0)rows.push('')
    rows[rows.length-1]+=cover+hydro+route
  }
  return {schema:1,source:'project',projection:'orthographic',shorelineVersion:2,rows,...(edits&&{edits})}
}
