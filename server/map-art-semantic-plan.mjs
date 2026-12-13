// Compile the author's grid into semantic terrain intent. Image generation must
// never receive the coordinate matrices or boundary silhouettes; the complete
// source remains stored separately for audit and observed-cell classification.
const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
const location=([x,y])=>{
  const vertical=y<.35?'northern':y>.65?'southern':'central';
  const horizontal=x<.35?'western':x>.65?'eastern':'middle';
  return vertical+' '+horizontal+' part';
};
const scale=area=>area<.015?'small local feature':area<.055?'local feature':area<.18?'substantial feature':'broad landscape region';
const pointKey=p=>p.map(n=>Number(n).toFixed(4)).join(',');
const center=points=>points.length?points.reduce((sum,p)=>[sum[0]+p[0]/points.length,sum[1]+p[1]/points.length],[0,0]):[.5,.5];
function cellsIn(text){
  const cells=new Set();
  for(const match of String(text??'').matchAll(/([A-J])(\d{1,2})(?:[–-]([A-J])(\d{1,2}))?/g)){
    const first=(Number(match[2])-1)*10+match[1].charCodeAt(0)-65;
    const last=match[3]?(Number(match[4])-1)*10+match[3].charCodeAt(0)-65:first;
    if(first<0||last>=200||last<first)continue;
    for(let i=first;i<=last;i++)cells.add(i);
  }
  return[...cells];
}
const cellPoint=i=>[(i%10+.5)/10,(Math.floor(i/10)+.5)/20];
function areaMeaning(text){
  const cells=cellsIn(text),points=cells.map(cellPoint);
  return{neighborhood:location(center(points)),scale:scale(cells.length/200)};
}
function distribution(text){
  return[...new Set(cellsIn(text).map(i=>location(cellPoint(i))))];
}
// Older source records omitted explicitly painted hills unless their summits
// were classified flat. Recover only authored terrain areas, never procedural
// base relief; this also works without asking old clients for another paid run.
function withAuthoredHighlands(source,original){
  const regions=[...original],used=new Set(regions.map(r=>r.id));
  for(const place of source.places??[]){
    if(!['hill','ridge','mountain','mountains'].includes(place.kind))continue;
    for(const area of place.areas??[]){
      const cells=cellsIn(area);
      if(cells.length<3)continue;
      const points=cells.map(cellPoint),represented=regions.some(r=>['plateau','elevated-flat-ground','elevated-landmass'].includes(r.kind)&&Array.isArray(r.bounds)&&points.filter(p=>inside(p,r.bounds)).length>=points.length*.8);
      if(represented)continue;
      const elevations=cells.map(i=>source.elevationSamplesMetres?.[Math.floor(i/10)]?.[i%10]).filter(Number.isFinite);
      const xs=cells.map(i=>i%10),ys=cells.map(i=>Math.floor(i/10));
      let suffix=1;while(used.has('elevated-landmass-'+suffix))suffix++;
      const id='elevated-landmass-'+suffix;used.add(id);
      regions.push({id,kind:'elevated-landmass',bounds:[Math.min(...xs)/10,Math.min(...ys)/20,(Math.max(...xs)+1)/10,(Math.max(...ys)+1)/20],center:center(points),areaFraction:cells.length/200,...(elevations.length?{elevationMetres:[Math.min(...elevations),Math.max(...elevations)]}:{}),mustBeVisible:true});
    }
  }
  return regions;
}
function highlandRelations(anchors,regions){
  const northToSouth=[...(anchors.northToSouth??[])],elevationOrder=[...(anchors.elevationOrder??[])];
  const existing=new Set((anchors.regions??[]).map(r=>r.id));
  for(const higher of regions.filter(r=>r.kind==='elevated-landmass'&&!existing.has(r.id)))for(const other of regions){
    if(other===higher||!Array.isArray(other.bounds)||Math.min(other.bounds[2],higher.bounds[2])<=Math.max(other.bounds[0],higher.bounds[0]))continue;
    if(other.bounds[3]<=higher.bounds[1])northToSouth.push({north:other.id,south:higher.id});
    if(higher.bounds[3]<=other.bounds[1])northToSouth.push({north:higher.id,south:other.id});
    if(Array.isArray(higher.elevationMetres)&&other.elevationMetres?.[1]+20<higher.elevationMetres[0])elevationOrder.push({lower:other.id,higher:higher.id});
  }
  return{northToSouth,westToEast:anchors.westToEast??[],elevationOrder};
}
const inside=(p,b)=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3];
function relationToRegion(points,region){
  const b=region.bounds;
  if(!Array.isArray(b)||b.length!==4)return null;
  const atLat=points.filter(p=>p[1]>=b[1]&&p[1]<=b[3]);
  if(atLat.length&&atLat.every(p=>p[0]<b[0]))return{region:region.id,relation:'passes west of'};
  if(atLat.length&&atLat.every(p=>p[0]>b[2]))return{region:region.id,relation:'passes east of'};
  const atLon=points.filter(p=>p[0]>=b[0]&&p[0]<=b[2]);
  if(atLon.length&&atLon.every(p=>p[1]<b[1]))return{region:region.id,relation:'passes north of'};
  if(atLon.length&&atLon.every(p=>p[1]>b[3]))return{region:region.id,relation:'passes south of'};
  if(points.some(p=>inside(p,b)))return{region:region.id,relation:'within or along the margin of'};
  return null;
}
function frameSides(point){
  const sides=[];
  if(point[0]<=.0001)sides.push('west');
  if(point[0]>=.9999)sides.push('east');
  if(point[1]<=.0001)sides.push('north');
  if(point[1]>=.9999)sides.push('south');
  return sides;
}

// World-to-screen orientation is independent of the player's red/blue view.
// Bounds are used only to infer order; no outlines or sampled grid reach the
// renderer. The transitive reduction retains the complete strict axis order
// without repeating every distant pair in large authored maps.
function screenOrientation(regions){
  const known=regions.filter(r=>Array.isArray(r.bounds)&&r.bounds.length===4&&r.bounds.every(Number.isFinite));
  const order=axis=>{
    const end=axis+2,other=1-axis,otherEnd=other+2,pairs=[];
    for(const first of known)for(const second of known){
      if(first===second||first.bounds[end]>second.bounds[axis])continue;
      const sameBand=Math.min(first.bounds[otherEnd],second.bounds[otherEnd])>Math.max(first.bounds[other],second.bounds[other]);
      const peerPair=sameBand&&first.kind===second.kind;
      if(known.some(middle=>middle!==first&&middle!==second&&(!peerPair||middle.kind===first.kind)&&first.bounds[end]<=middle.bounds[axis]&&middle.bounds[end]<=second.bounds[axis]))continue;
      pairs.push(axis===0
        ?{left:first.id,right:second.id,arrangement:sameBand?'side-by-side in the same broad horizontal band':'relative left/right order'}
        :{top:first.id,bottom:second.id,arrangement:sameBand?'stacked in the same broad vertical corridor':'relative top/bottom order'});
    }
    return pairs;
  };
  const horizontal=x=>x<.2?'near left side':x<.4?'left of centre':x<.6?'central column':x<.8?'right of centre':'near right side';
  const vertical=y=>y<.2?'near top':y<.4?'upper part':y<.6?'middle part':y<.8?'lower part':'near bottom';
  return{
    axes:{top:'north',bottom:'south',left:'west',right:'east'},
    rule:'FIXED WORLD FRAME. Keep these screen axes and region relationships. Do not rotate, mirror or transpose the scene, even for the red player view. Naturalize individual shores, ridges and routes inside this oriented arrangement. A left/right pair must not become a top/bottom column, and top/bottom order must not become left/right order. Members of a shared band may have unequal outlines and modest offsets; no geometric symmetry is required. Listed orders also apply transitively.',
    regionAnchors:known.map(r=>({region:r.id,horizontal:horizontal(r.center?.[0]??(r.bounds[0]+r.bounds[2])/2),vertical:vertical(r.center?.[1]??(r.bounds[1]+r.bounds[3])/2),
      ...(r.bounds[2]-r.bounds[0]>.75?{extent:'extends broadly from left toward right in its stated top/bottom part'}:{})})),
    leftToRight:order(0),topToBottom:order(1),
  };
}

// Promote traversable gaps and complete vehicle links from pairwise graph
// facts into plain requirements. These are topology constraints, never shapes.
function criticalConnections(rawRoutes,roads,regions){
  const obstacles=regions.filter(r=>['lake','river','cliff-barrier'].includes(r.kind)&&Array.isArray(r.bounds));
  const requiredPassages=[],criticalTerrainRequirements=[];
  for(const [i,road]of roads.entries()){
    const raw=rawRoutes[i],relation=id=>road.terrainRelations.find(r=>r.region===id)?.relation;
    for(const pair of[
      {first:'passes east of',second:'passes west of',span:1,axis:'top-to-bottom (north–south)',firstSide:'left/west',secondSide:'right/east'},
      {first:'passes south of',second:'passes north of',span:0,axis:'left-to-right (west–east)',firstSide:'top/north',secondSide:'bottom/south'},
    ])for(const first of obstacles.filter(r=>relation(r.id)===pair.first))for(const second of obstacles.filter(r=>relation(r.id)===pair.second)){
      const low=Math.max(first.bounds[pair.span],second.bounds[pair.span]),high=Math.min(first.bounds[pair.span+2],second.bounds[pair.span+2]);
      if(low>=high||!raw.points.some(p=>p[pair.span]>=low&&p[pair.span]<=high))continue;
      const gap=first.kind==='cliff-barrier'||second.kind==='cliff-barrier'?'natural dry notch through the escarpment':'dry land corridor between the water bodies';
      requiredPassages.push({route:road.id,kind:road.kind,between:[first.id,second.id],axis:pair.axis,requirement:gap});
      criticalTerrainRequirements.push(`Keep ${first.id} on the ${pair.firstSide} and ${second.id} on the ${pair.secondSide} of ${road.id}, separated by a visible ${gap} running ${pair.axis}. The ${road.kind} continues through this gap from one side to the other at its specified ${road.widthMetres.join('–')} metre width. Do not rotate this opening onto the other screen axis, merge the obstacles across the passage, terminate the route at a cliff, or paint a route over an unbroken rock wall or water. The land gap may be wider than the route and must look geologically plausible.`);
    }
    if(!['road','dirt-road','highway'].includes(road.kind))continue;
    const sides=['west','east'].map(side=>({side,barriers:obstacles.filter(r=>r.kind==='cliff-barrier'&&relation(r.id)==='passes '+side+' of')}));
    for(const {side,barriers}of sides)if(barriers.length&&!sides.find(s=>s.side!==side).barriers.length)
      criticalTerrainRequirements.push(`Preserve ${road.id} as a continuous ${road.kind} vehicle bypass on the ${side} side of ${barriers.map(r=>r.id).join(' and ')}. It must reach both ends of its connection while staying outside the cliff barrier; do not turn it into a walking path, cross the cliff, or move it to the opposite flank.`);
  }
  // A cross-link may be split at walking junctions. Rejoin only vehicle edges
  // whose authored course is predominantly east–west, not the whole road loop.
  const remaining=new Set(roads.flatMap((road,i)=>{
    const p=rawRoutes[i].points,xs=p.map(p=>p[0]),ys=p.map(p=>p[1]);
    const dx=Math.max(...xs)-Math.min(...xs),dy=Math.max(...ys)-Math.min(...ys);
    return ['road','dirt-road','highway'].includes(road.kind)&&dx>.1&&dx>dy*2?[i]:[];
  }));
  for(const start of [...remaining]){
    if(!remaining.delete(start))continue;
    const group=[start];
    for(const i of group)for(const next of [...remaining])if(roads[next].kind===roads[start].kind&&[roads[i].from,roads[i].to].some(n=>n===roads[next].from||n===roads[next].to)){remaining.delete(next);group.push(next);}
    const points=group.flatMap(i=>rawRoutes[i].points),sides=[];
    for(const water of obstacles.filter(r=>r.kind==='lake'||r.kind==='river')){
      const relation=relationToRegion(points,water)?.relation;
      if(relation==='passes north of'||relation==='passes south of')sides.push(relation.slice(7)+' '+water.id);
    }
    criticalTerrainRequirements.push(`Retain the complete transverse vehicle connection ${group.map(i=>roads[i].id).join(' + ')}${sides.length?' '+sides.join(' and '):''}, connecting left to right (west–east). Its joined segments remain one continuous ${roads[start].kind} carriageway at their specified vehicle widths, including where a footpath meets or crosses it. Do not downgrade a cross-link to a footpath or relocate it across a lake or cliff. Its real alignment may curve naturally; only the connection and terrain side are fixed.`);
  }
  return{requiredPassages,criticalTerrainRequirements};
}

export function buildMapSemanticPlan(description){
  const source=typeof description==='string'?JSON.parse(description):description;
  const anchors=source?.spatialAnchors??{},rawRegions=withAuthoredHighlands(source,Array.isArray(anchors.regions)?anchors.regions:[]);
  const regions=rawRegions.map(region=>({
    id:region.id,kind:region.kind,neighborhood:location(validPoint(region.center)?region.center:[.5,.5]),
    scale:scale(region.areaFraction??0),...(Array.isArray(region.elevationMetres)?{elevationMetres:region.elevationMetres}:{}),required:region.mustBeVisible!==false,
    ...(region.bounds?.[2]-region.bounds?.[0]>.75?{extent:'spans much of the landscape from west to east'}:{}),
  }));
  const rawRoutes=(Array.isArray(anchors.routes)?anchors.routes:[]).filter(r=>Array.isArray(r.points)&&r.points.length>=2&&r.points.every(validPoint));
  const nodes=[],nodeByPoint=new Map(),nodeDegrees=new Map();
  const nodeAt=point=>{
    const key=pointKey(point);
    if(!nodeByPoint.has(key)){
      const id='junction-'+(nodes.length+1),sides=frameSides(point);
      nodes.push({id,neighborhood:location(point),...(sides.length?{frameConnections:sides}:{})});
      nodeByPoint.set(key,id);
    }
    const id=nodeByPoint.get(key);nodeDegrees.set(id,(nodeDegrees.get(id)??0)+1);return id;
  };
  const roads=rawRoutes.map(route=>({
    id:route.id,kind:route.kind,from:nodeAt(route.points[0]),to:nodeAt(route.points.at(-1)),
    widthMetres:route.widthMetres,surface:route.surface,
    neighborhoods:[...new Set(route.points.map(location))],
    // Only barriers, water and high ground need side constraints. Buildings are
    // connected by plausible local access lanes, not a web of pairwise commands.
    terrainRelations:rawRegions.filter(r=>['lake','river','cliff-barrier','plateau','elevated-flat-ground','elevated-landmass'].includes(r.kind))
      .map(r=>relationToRegion(route.points,r)).filter(Boolean),
  }));
  for(const node of nodes)node.role=node.frameConnections?'entry or exit':nodeDegrees.get(node.id)>2?'shared route junction':nodeDegrees.get(node.id)===2?'route connection':'local route endpoint';
  const places=(source.places??[]).map(place=>({kind:place.kind,areas:(place.areas??[]).map(areaMeaning)}));
  const crossings=(source.crossings??[]).map(crossing=>{
    const cells=cellsIn(crossing.at),points=cells.map(cellPoint);
    const nearby=rawRoutes.filter(r=>r.points.some(p=>points.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<.065))).map(r=>r.id);
    return{kind:crossing.kind,...areaMeaning(crossing.at),routes:nearby};
  });
  const unknownBlocked=[];
  for(const [row,value]of(source.passabilityRows??[]).entries())for(let col=0;col<String(value).length&&col<10;col++){
    if(value[col]!=='X'||row>=20)continue;
    const p=cellPoint(row*10+col);
    if(!rawRegions.some(r=>['lake','river','cliff-barrier'].includes(r.kind)&&Array.isArray(r.bounds)&&inside(p,r.bounds)))unknownBlocked.push(location(p));
  }
  return{
    intent:'natural-terrain-v1',landscapeType:source.landscape??'mixed landscape',
    extentKilometres:{westEast:5,northSouth:10},orientation:'north at top',
    screenOrientationContract:screenOrientation(rawRegions),
    interpretation:'Semantic plan only. Neighborhoods and scale categories are approximate; invent natural independent landform outlines, plausible drainage and terrain-aware route alignments. Region IDs and graph node IDs express identity and connectivity, never geometric shapes. Keep required features, broad relative sides, elevation hierarchy and route connections. Different branches sharing one node meet at the same natural junction. Do not render labels or IDs.',
    ...criticalConnections(rawRoutes,roads,rawRegions),
    regions,
    relativeOrder:highlandRelations(anchors,rawRegions),
    routeNetwork:{nodes,edges:roads},
    featureAnnotationsMeaning:'These refine the types of the same planned regions (for example village refines settlement), not additional copies. A named feature without a corresponding region is also required.',
    featureAnnotations:places,
    crossings,
    groundCover:(source.groundCover??[]).map(cover=>({kind:cover.kind,neighborhoods:distribution(cover.near)})),
    relief:(source.reliefAreas??[]).filter(area=>area.kind!=='plain').map(area=>({kind:area.kind,neighborhoods:distribution(area.at)})),
    ...(unknownBlocked.length?{otherImpassableNeighborhoods:[...new Set(unknownBlocked)]}:{}),
    labels:(source.authoredLabels??[]).map(label=>({neighborhood:areaMeaning(label.at).neighborhood,meaning:label.label})),
    notes:(source.regionalArtNotes??[]).map(note=>({neighborhoods:distribution(note.near),meaning:note.detail})),
  };
}
