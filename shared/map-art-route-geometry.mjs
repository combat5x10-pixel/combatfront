// Canonical route geometry shared by the composition image and saved plan.
// Only repeated monotone brush stairs get the larger realignment allowance;
// genuine detours, endpoints, frame contacts and obstacle sides are retained.
export const routeMacroGeometryVersion='macro-geometry-v1';
export const brushRealignmentMetres=375;
const dimensions=[5000,10000];
const metric=p=>p.map((v,i)=>v*dimensions[i]);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const equal=(a,b)=>distance(a,b)<.01;
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
function segmentDistance(p,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],span=dx*dx+dy*dy;
  const t=span?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/span)):0;
  return distance(p,[a[0]+dx*t,a[1]+dy*t]);
}
const lineDistance=(p,line)=>Math.min(...line.slice(1).map((b,i)=>segmentDistance(p,line[i],b)));
function simplify(points,tolerance){
  const keep=new Set([0,points.length-1]),pending=[[0,points.length-1]];
  while(pending.length){
    const [a,b]=pending.pop();let index=-1,farthest=tolerance;
    for(let i=a+1;i<b;i++){const d=segmentDistance(points[i],points[a],points[b]);if(d>farthest){index=i;farthest=d;}}
    if(index>=0){keep.add(index);pending.push([a,index],[index,b]);}
  }
  return [...keep].sort((a,b)=>a-b).map(i=>points[i]);
}
function sample(line,spacing=50){
  const result=[];
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],count=Math.max(1,Math.ceil(distance(a,b)/spacing));
    for(let j=0;j<count;j++)result.push(mix(a,b,j/count));
  }
  result.push(line.at(-1));return result;
}
const inBounds=(p,b)=>p[0]>b[0]+.5&&p[0]<b[2]-.5&&p[1]>b[1]+.5&&p[1]<b[3]-.5;
function geometryGuard(original,regions,ordinaryAllowance){
  const obstacles=regions.filter(r=>['lake','river','cliff-barrier'].includes(r.kind)&&Array.isArray(r.bounds)&&r.bounds.length===4)
    .map(r=>r.bounds.map((v,i)=>v*dimensions[i%2]));
  const source=sample(original,35);
  const originalCrossings=obstacles.map(b=>source.some(p=>inBounds(p,b)));
  return candidate=>{
    const points=sample(candidate,35);
    if(points.some(p=>p.some((v,i)=>v<0||v>dimensions[i])))return false;
    for(let i=0;i<obstacles.length;i++)for(const p of points){
      if(!inBounds(p,obstacles[i]))continue;
      // Authored bridge/crossing routes may retain their original crossing,
      // but simplification cannot invent a different passage through water.
      if(!originalCrossings[i]||lineDistance(p,original)>ordinaryAllowance)return false;
    }
    return true;
  };
}
function brushAxis(a,b){
  const d=[b[0]-a[0],b[1]-a[1]],span=distance(a,b);
  if(span<1||span>750.1)return null;
  if(Math.abs(d[1])<.1)return{axis:0,sign:Math.sign(d[0])};
  if(Math.abs(d[0])<.1)return{axis:1,sign:Math.sign(d[1])};
  return null;
}
function removeBrushStairs(points,safe){
  const result=[points[0]];
  for(let start=0;start<points.length-1;){
    const signs=[0,0];let previous=-1,turns=0,end=start;
    for(let next=start+1;next<points.length;next++){
      const direction=brushAxis(points[next-1],points[next]);
      if(!direction||signs[direction.axis]&&signs[direction.axis]!==direction.sign)break;
      signs[direction.axis]=direction.sign;
      if(previous>=0&&previous!==direction.axis)turns++;
      previous=direction.axis;end=next;
    }
    if(turns>=2){
      const original=points.slice(start,end+1),reduced=simplify(original,brushRealignmentMetres);
      // RDP bounds source-to-realization distance; check the reverse direction
      // too so a shortcut cannot leave the actual brush corridor.
      if(reduced.length<original.length&&sample(reduced).every(p=>lineDistance(p,original)<=brushRealignmentMetres)&&safe(reduced)){
        result.push(...reduced.slice(1));start=end;continue;
      }
    }
    result.push(points[++start]);
  }
  return simplify(result,.01);
}
function curved(points,allowance){
  if(points.length<3)return points;
  const output=[points[0]];
  for(let i=1;i<points.length-1;i++){
    const previous=points[i-1],corner=points[i],next=points[i+1];
    const incoming=distance(previous,corner),outgoing=distance(corner,next);
    const trim=Math.min(allowance*2, incoming*.42,outgoing*.42);
    const a=mix(corner,previous,trim/incoming),b=mix(corner,next,trim/outgoing);
    output.push(a);
    for(let step=1;step<=8;step++){
      const t=step/8;output.push([0,1].map(axis=>(1-t)**2*a[axis]+2*(1-t)*t*corner[axis]+t*t*b[axis]));
    }
  }
  output.push(points.at(-1));return output;
}
function broadAlignment(points,route){
  if(points.length!==2||!['road','dirt-road','highway','footpath'].includes(route.kind)||distance(...points)<1400)return points;
  const [a,b]=points,span=distance(a,b),phase=[...String(route.id)].reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))>>>0,7);
  const bow=(route.kind==='footpath'?65:95)*(phase%2?1:-1),result=[];
  for(let i=0;i<=12;i++){
    const t=i/12,offset=bow*4*t*(1-t);
    result.push([a[0]+(b[0]-a[0])*t-(b[1]-a[1])*offset/span,a[1]+(b[1]-a[1])*t+(b[0]-a[0])*offset/span]);
  }
  return result;
}
export function naturalRoutePoints(route,regions=[]){
  const source=route.points.map(metric).filter((p,i,all)=>!i||!equal(p,all[i-1]));
  if(source.length<2)return route.points.map(p=>[...p]);
  const ordinaryAllowance=['railway','footpath'].includes(route.kind)?125:150;
  const safe=geometryGuard(source,regions,ordinaryAllowance);
  const ordinary=simplify(source,.01);
  const macro=['road','dirt-road','highway'].includes(route.kind)?removeBrushStairs(source,safe):ordinary;
  const allowance=JSON.stringify(macro)===JSON.stringify(ordinary)?ordinaryAllowance:brushRealignmentMetres;
  const permitted=candidate=>safe(candidate)&&sample(candidate).every(p=>lineDistance(p,source)<=allowance)&&sample(source).every(p=>lineDistance(p,candidate)<=allowance);
  const smooth=curved(macro,ordinaryAllowance*.7);
  let realized=permitted(smooth)?smooth:macro;
  const broad=broadAlignment(realized,route);
  if(permitted(broad))realized=broad;
  let compact=simplify(realized,18);
  if(!permitted(compact))compact=simplify(realized,.1);
  // This is the exact compact polyline used by both clients and the provider,
  // not independently sampled geometry with subtly different bend targets.
  const result=compact.map(p=>p.map((v,i)=>Math.round(v/dimensions[i]*10000)/10000));
  result[0]=[...route.points[0]];result[result.length-1]=[...route.points.at(-1)];
  return result;
}
