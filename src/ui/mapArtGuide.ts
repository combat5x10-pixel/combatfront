import { WORKSHOP_COLS, WORKSHOP_ROWS, type EditorMap } from '../core/maps/mapWorkshop'
import {surfaceCell} from './mapEditorSurface'
import {crossingAxis,workshopCrossings} from '../core/maps/workshopCrossings'
import { itemById } from '../core/maps/workshopCatalog'
import {drawMapArtComposition} from './mapArtComposition'
import {drawMapArtStyle} from './mapArtStyle'
import {mapArtSpatialAnchors} from './mapArtSpatialAnchors'

type ArtMap = EditorMap & { notes?: { text: string; cells: number[] }[] }

function cellName(index: number): string {
  return String.fromCharCode(65 + index % WORKSHOP_COLS) + (1 + Math.floor(index / WORKSHOP_COLS))
}

// Compact adjacent cells on the same row without including unselected cells.
function region(cells: readonly number[]): string {
  const indices = [...new Set(cells)].sort((a, b) => a - b)
  const spans: string[] = []
  for (let i = 0; i < indices.length; i++) {
    const start = indices[i]
    let end = start
    while (end % WORKSHOP_COLS < WORKSHOP_COLS - 1 && indices[i + 1] === end + 1) end = indices[++i]
    spans.push(start === end ? cellName(start) : cellName(start) + '–' + cellName(end))
  }
  return spans.join(', ')
}

// Eight-neighbour connectivity keeps a diagonally drawn river or road continuous.
function components(indices:number[]):number[][] {
  const remaining=new Set(indices)
  const groups:number[][]=[]
  for(const first of indices) {
    if(!remaining.delete(first))continue
    const group=[first]
    for(const i of group){
      const col=i%WORKSHOP_COLS,row=Math.floor(i/WORKSHOP_COLS)
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
        const x=col+dx,y=row+dy
        if(x<0||x>=WORKSHOP_COLS||y<0||y>=WORKSHOP_ROWS)continue
        const next=y*WORKSHOP_COLS+x
        if(remaining.delete(next))group.push(next)
      }
    }
    groups.push(group)
  }
  return groups
}

function boundaryContacts(cells:number[]) {
  const sides:Record<string,string>={}
  const filters:Record<string,(i:number)=>boolean>={
    west:i=>i%WORKSHOP_COLS===0,east:i=>i%WORKSHOP_COLS===WORKSHOP_COLS-1,
    north:i=>i<WORKSHOP_COLS,south:i=>i>=WORKSHOP_COLS*(WORKSHOP_ROWS-1),
  }
  for(const [name,test] of Object.entries(filters)){
    const edge=cells.filter(test)
    if(edge.length)sides[name]=region(edge)
  }
  return sides
}

export function describeMapLandscape(map: ArtMap): string {
  const tiles = map.cells.map((_,i) => surfaceCell(map,i))
  const land = new Map<string,number[]>(), lines = new Map<string,number[]>(), cover = new Map<string,number[]>()
  function include(group: Map<string,number[]>, id:string,i:number) {
    const cells=group.get(id)??[]
    cells.push(i)
    group.set(id,cells)
  }
  tiles.forEach((tile,i)=>{
    const {feature}=map.cells[i], {water}=tile.cell.layers
    if(water==='river')include(lines,feature==='stream'?'stream':'river',i)
    if(water==='pond')include(land,feature==='pond'?'pond':'lake',i)
    if(water==='wetland')include(cover,'wetland',i)
    else if(['field','woods','sand','rock'].includes(tile.underlay))include(cover,tile.underlay,i)
    if(feature && !['river','stream','lake','pond'].includes(feature))include(land,feature,i)
    if(tile.settlement)include(land,tile.settlement,i)
    const facility=tile.infrastructure && itemById.get(tile.infrastructure)
    if(facility && facility.visual!=='bridge')include(facility.linear?lines:land,facility.id,i)
  })
  const crossings=workshopCrossings(map)
  for(const {cells} of crossings){
    // A crossing occupies the infrastructure slot. Rejoin the authored routes
    // at its approaches when describing a road or railway passing over it.
    const [dx,dy]=crossingAxis(tiles,cells[0])
    const span=new Set(cells), carried=new Set<string>()
    for(const i of cells)for(const sign of [-1,1]){
      const x=i%WORKSHOP_COLS+sign*dx, y=Math.floor(i/WORKSHOP_COLS)+sign*dy
      if(x<0||x>=WORKSHOP_COLS||y<0||y>=WORKSHOP_ROWS)continue
      const next=y*WORKSHOP_COLS+x
      if(span.has(next))continue
      const id=tiles[next].infrastructure, item=id && itemById.get(id)
      if(item && item.linear && item.visual!=='bridge')carried.add(item.id)
    }
    for(const kind of carried)for(const i of cells)include(lines,kind,i)
  }
  const rows=Array.from({length:WORKSHOP_ROWS},(_,y)=>tiles.slice(y*WORKSHOP_COLS,(y+1)*WORKSHOP_COLS))
  // Named objects are whole connected areas; ten adjoining village samples are
  // one village, and a river's extent cannot become ten individual ponds.
  return JSON.stringify({
    landscape:map.baseId,
    landscapeIntent:'natural-terrain-v1',
    grid:{columns:WORKSHOP_COLS,rows:WORKSHOP_ROWS,cellMetres:500,north:'top',references:'A–J west to east; 1–20 north to south'},
    guideLegend:'The geometry guide is semantic, not photographic. BLUE means water; PURPLE means an impassable rock/cliff barrier; TERRACOTTA RED means a whole settlement footprint, including the small ones; cool grey means a facility; ordinary rock is neutral grey; dark green is woodland; ochre is cultivated ground. Broad pale yellow-green areas are higher ground; darker olive areas are lower ground. Smooth brightness follows relative elevation, with no contour ink. Pale continuous curves are routes. Hairline curves are single-file footpaths 1–2 metres wide, clearly narrower than vehicle roads of 5–8 metres. Guide stroke widths aid visibility; spatialAnchors.routes specifies the actual physical width and complete route graph, including any authored transverse roads. Do not widen a footpath into a vehicle road or paired wheel tracks. Discard these semantic colors in the photograph. Region locations and strokes show broad intent, not exact outlines: realize a plausible terrain system with independent asymmetric shores, ridges and settlements, preserving the important relative geography and route connections. The style atlas supplies realistic materials only.',
    spatialAnchors:mapArtSpatialAnchors(map),
    photographicReference:'The style atlas contains six disconnected material and photographic-style samples from existing KOMBAT aerial maps. Their positions, boundaries and adjacent tiles have no geographic meaning. Use their surface detail, realistic roofs and trees, scale, overhead camera and lighting, never their composition. The final image is one uninterrupted aerial photograph, with no montage borders.',
    samplingMeaning:'The 10 by 20 coordinates below are planning samples at 500 metres, not visible land parcels. Adjacent samples of a settlement are one settlement footprint, not repeated building groups. Adjacent field samples are one farming area, not compulsory identical square fields. The grid is an approximate planning sketch, not a surveyed site. Freely reshape shores, cliff rims, hills and road alignments around coherent landforms and drainage, and vary the shape, length and width of neighboring regions. Retain broad locations, connections, frame sides, barriers and dry passes; junction coordinates and cell boundaries may shift. Do not reconstruct a checkerboard, parallel bands, mirrored twin landforms or the stair-step shape of a cell brush. Preserve legitimate engineered straight sections where geographically plausible, rather than adding arbitrary wiggles everywhere.',
    places:Array.from(land,([kind,cells])=>({kind,areas:components(cells).map(region)})),
    corridors:Array.from(lines,([kind,cells])=>({kind,networks:components(cells).map(group=>({
      through:region(group),frameContacts:boundaryContacts(group),
    }))})),
    crossings:crossings.map(({kind,cells})=>({kind,at:region(cells)})),
    groundCover:Array.from(cover,([kind,cells])=>({kind,near:region(cells)})),
    elevationSamplesMetres:rows.map(row=>row.map(t=>Math.round(t.elevationM))),
    passabilityLegend:'One character per schematic sample: P traversable ground, X impassable. These express intended barriers, separate bypass routes and dry traversable gaps, not exact square boundaries in the final photograph. Real contours can cross cell boundaries; classify actual resulting cells after generation. A road or trail does not authorize an extra crossing through a barrier.',
    passabilityRows:rows.map(row=>row.map(tile=>tile.blocked?'X':'P').join('')),
    reliefAreas:Array.from(new Set(tiles.map(tile=>tile.cell.visual!.relief)),kind=>({
      kind,at:region(tiles.flatMap((tile,i)=>tile.cell.visual!.relief===kind?[i]:[])),
    })),
    authoredLabels:map.cells.flatMap((cell,i)=>cell.overrides?.label?[{at:cellName(i),label:cell.overrides.label}]:[]),
    regionalArtNotes:map.notes?.map(note=>({near:region(note.cells),detail:note.text}))??[],
  })
}

function jpeg(canvas: HTMLCanvasElement): string {
  for (const quality of [.88, .76, .62, .46]) {
    const image = canvas.toDataURL('image/jpeg', quality)
    if (image.startsWith('data:image/jpeg;base64,') && image.length <= 500_000) return image
  }
  throw new Error('Не удалось подготовить компактное изображение для генерации.')
}

export async function buildMapArtInput(map: ArtMap) {
  const guide = document.createElement('canvas'),style=document.createElement('canvas')
  guide.width = WORKSHOP_COLS*100
  guide.height = WORKSHOP_ROWS*100
  try {
    const ctx = guide.getContext('2d')
    if (!ctx) throw new Error('Не удалось подготовить изображение вашей схемы.')
    const description=describeMapLandscape(map)
    drawMapArtComposition(ctx,description)
    await drawMapArtStyle(style)
    return {layout:'landscape-photo-v5',generationRecipe:'natural-v181-refined-v1',guideRole:'composition-reference-v2',guide:jpeg(guide),style:jpeg(style),description}
  } finally {
    guide.width = guide.height = style.width = style.height = 1
  }
}
