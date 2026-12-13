// A map cell is 500 m, but natural geography must not reproduce its square
// outline. These tolerances constrain location and scale, not painted contours.
import {naturalRoutePoints,routeMacroGeometryVersion,brushRealignmentMetres} from '../shared/map-art-route-geometry.mjs';
const dimensions=[5000,10000];
const percent=point=>point.map(value=>Math.round(value*10000)/100);
export const geographyPolicy={
  id:'bounded-geography-v1',
  routeRealization:routeMacroGeometryVersion,brushRealignmentMetres,
  coordinates:'[x,y] percentages of the complete image; origin top-left, x east, y south. One percent is 50 m east–west or 100 m north–south.',
  regionCenterDriftMetres:150,regionSpanScaleRange:[.7,1.3],outlineMarginMetres:250,junctionDriftMetres:125,
  rule:'Every feature, connection and crossing is required. Keep region centers, spans, margins and dominant axes within stated limits; spans are extents, not rectangular outlines. Preserve separate barriers, dry passages, route classes, flank sides and shared junctions. Route waypoints already remove brush stairs: brushRealignmentMetres was a compiler limit, not additional generation freedom. Each route must stay continuous within its saved canonical corridor. Corridor allowance is lateral placement freedom, not road width; no drift may merge barriers or create crossings.',
};
export function regionPlacement(region){
  const b=region.bounds;
  if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite))return {};
  const at=Array.isArray(region.center)&&region.center.length===2?region.center:[(b[0]+b[2])/2,(b[1]+b[3])/2];
  return{placement:{atPercent:percent(at),spanMetres:[Math.round((b[2]-b[0])*dimensions[0]),Math.round((b[3]-b[1])*dimensions[1])]}};
}
export const junctionPosition=point=>({atPercent:percent(point)});
export function routeCorridor(route,regions=[]){
  const maxDeviationMetres=['footpath','railway'].includes(route.kind)?125:150;
  return{corridor:{waypointsPercent:naturalRoutePoints(route,regions).map(percent),maxDeviationMetres}};
}
