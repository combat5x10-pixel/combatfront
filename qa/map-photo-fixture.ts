import {applyTool,createMap,setTileOverrides} from '../src/core/maps/mapWorkshop'
import {createMapArtStructure,mapArtStructurePixels,mapArtRouteWidth} from '../src/ui/mapArtStructure'
import {describeMapLandscape} from '../src/ui/mapArtGuide'
export {MAP_ART_STYLE_ATLAS,MAP_ART_STYLE_CROPS,mapArtStyleDestination} from '../shared/map-art-style'
export {createMapArtStructure,mapArtStructurePixels,mapArtRouteWidth,describeMapLandscape}
export {buildMapArtComposition,mapArtCompositionSvg} from '../src/ui/mapArtComposition'

// A declared synthetic regression case, never substituted for a player's map.
// Plateau behind two cliff faces; two outer road bypasses and a narrow middle
// footpath. The former raw editor guide imprinted squares and building icons.
export function photoRegressionMap(){
  let map=createMap('plateau',20261123)
  map=applyTool(map,'meadow',Array.from({length:200},(_,i)=>i))
  for(let r=0;r<20;r++)for(let c=0;c<10;c++){
    const z=r<11?42+r*2:r===11?100:r===12?220:300+(r-13)*2
    map=setTileOverrides(map,[r*10+c],{elevationM:z,relief:r>=13?'plain':r>=11?'slope':'plain',...(r===17&&c===4?{label:'Плато'}:{})})
  }
  map=applyTool(map,'crop',[42,43,46,47,62,63,66,67,72,73,76,77])
  map=applyTool(map,'wood',[81,82,87,88,141,148,151,158])
  map=applyTool(map,'lake',[101,102,103,104,106,107,108])
  map=setTileOverrides(map,[101,102,103,104,106,107,108],{elevationM:60,relief:'water'})
  map=applyTool(map,'cliff',[111,112,113,114,116,117,118,121,122,123,124,126,127,128])
  map=applyTool(map,'road',Array.from({length:20},(_,r)=>[r*10,r*10+9]).flat())
  map=applyTool(map,'road',Array.from({length:10},(_,c)=>[50+c,90+c]).flat())
  map=applyTool(map,'footpath',Array.from({length:10},(_,r)=>(r+5)*10+5))
  map=applyTool(map,'village',[12,13,22,23,16,17,26,27,161,171,168,178])
  return {...map,notes:[{text:'Фотореалистичная местность. Широкое естественное плато на юге; два обрыва, узкая тропа между ними и две дороги в обход по краям. Озёра у подножия склона с естественными берегами. Северные посёлки — целые поселения, не значки в каждой клетке.',cells:[101,104,106,108,111,114,116,118,125,174]}]}
}
