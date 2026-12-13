export type RoutePoint=[number,number];
export type NaturalRoute={id:string;kind:string;points:RoutePoint[]};
export type RouteRegion={kind:string;bounds:number[]};
export const routeMacroGeometryVersion:'macro-geometry-v1';
export const brushRealignmentMetres:375;
export function naturalRoutePoints(route:NaturalRoute,regions?:RouteRegion[]):RoutePoint[];
