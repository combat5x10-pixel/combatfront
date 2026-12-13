/** Canonical shared world. Coordinates are normalized in the 916×1717 source atlas.
 * Roads were traced from src/assets/brigade/rear.webp, never generated between endpoints.
 * Simulation, road routes and recordings always retain these coordinates. */
export interface WorldPoint { x:number; y:number }
export interface WorldRoadNode extends WorldPoint { id:number }
export interface WorldRoadEdge { a:number; b:number; length:number; road:string; bridge:boolean }
export interface RoadEndpoint { kind:'rear'|'district'; index:number; side?:'blue'|'red' }
export const WORLD_SOURCE = { width:916, height:1717 }
export const WORLD_EXTENT_X=1.54
export const FRONT_SPLIT=.54
export const WORLD_DEPTH=20/(1-FRONT_SPLIT)
export const WORLD_LENGTH=90
export const normalizedWorldPoint=(x:number,y:number):WorldPoint=>({x:x/916,y:y/1717})
export function canonicalIndex(index:number,count=9){return (9-count)/2+index}
export function canonicalCrop(index:number,count=9){return {x:FRONT_SPLIT,y:canonicalIndex(index,count)/9,width:1-FRONT_SPLIT,height:1/9}}
export function tacticalToWorld(index:number,col:number,row:number,count=9):WorldPoint{return {x:FRONT_SPLIT+(19.5-row)/20*(1-FRONT_SPLIT),y:(canonicalIndex(index,count)+(col+.5)/10)/9}}
export function worldToTactical(index:number,p:WorldPoint,count=9){return {col:Math.max(0,Math.min(9,Math.floor((p.y*9-canonicalIndex(index,count))*10))),row:Math.max(0,Math.min(19,Math.floor(20-(p.x-FRONT_SPLIT)/(1-FRONT_SPLIT)*20)))}}
export const worldDistance=(a:WorldPoint,b:WorldPoint)=>Math.hypot((b.x-a.x)*WORLD_DEPTH,(b.y-a.y)*WORLD_LENGTH)
type Pixel=[number,number]
interface Trace {id:string;points:Pixel[];bridges?:number[]}
/** A vertex is included at every connection. Curves retain intermediate traced vertices. */
const traces:Trace[]=[
 {id:'rear-trunk',points:[[122,0],[126,32],[151,90],[181,151],[197,194],[206,248],[215,287],[219,319],[221,366],[212,410],[199,462],[189,508],[188,537],[193,576],[200,600],[206,615],[205,657],[197,690],[195,726],[192,756],[203,791],[224,835],[240,874],[241,920],[246,972],[253,1034],[249,1066],[242,1098],[241,1130],[241,1173],[237,1211],[231,1252],[238,1276],[258,1330],[274,1378],[285,1424],[277,1488],[286,1528],[299,1568],[309,1602],[316,1645],[317,1691],[315,1717]],bridges:[14,24,25,40]},
 {id:'north-cross',points:[[206,248],[246,244],[292,237],[362,229],[408,229],[450,223],[489,207],[547,194],[613,178],[650,171],[700,188],[716,187],[750,173],[776,185],[813,216],[853,230],[916,245]]},
 {id:'north-village',points:[[450,223],[449,203],[448,184],[445,171],[450,153],[469,145],[474,131],[477,118],[484,111],[507,115],[537,103],[547,99],[561,94],[587,85],[615,67],[627,72],[660,68],[690,50],[720,41],[750,32],[806,33],[841,36],[863,57],[873,83],[884,106],[874,132],[848,151],[831,173],[817,195],[813,216]]},
 {id:'north-east',points:[[615,67],[631,104],[645,137],[650,171],[646,205],[662,241],[681,268],[700,279],[721,284],[756,283],[779,312],[796,351],[783,388],[770,419],[748,451],[720,475],[702,513],[702,541]]},
 {id:'lake-access',points:[[212,410],[266,402],[323,386],[367,359],[402,348],[478,341],[547,338],[594,335],[640,324],[681,293],[721,284],[756,283],[808,268],[850,259],[916,263]]},
 {id:'mine-north-access',points:[[193,576],[242,563],[303,563],[336,550],[358,523],[393,509],[435,501],[479,491],[548,503],[578,520],[625,539],[665,545],[702,541],[736,544],[789,531],[848,497],[916,483]]},
 {id:'mine-west-ring',points:[[665,545],[607,559],[551,582],[500,608],[460,631],[419,641],[429,661],[467,666],[508,676],[515,721],[550,769],[594,785],[604,776]]},
 {id:'mine-trunk',points:[[702,541],[685,570],[672,599],[646,652],[627,705],[611,757],[604,776],[596,805],[593,830],[574,848],[549,851],[513,850],[490,845]]},
 {id:'mine-east-access',points:[[702,541],[716,577],[716,615],[734,637],[780,640],[848,646],[889,638],[916,615]]},
 {id:'town-mine-bridge',points:[[195,726],[250,727],[288,725],[335,733],[376,762],[421,795],[464,816],[487,817],[514,821],[553,831],[593,830],[627,816],[660,817],[700,823],[733,817],[749,802],[739,770],[737,724],[736,680],[734,637]],bridges:[6,7]},
 {id:'middle-east-access',points:[[733,817],[748,841],[775,861],[827,867],[851,875],[874,853],[916,840]]},
 {id:'middle-meadow-access',points:[[240,874],[280,880],[318,887],[344,902],[367,921],[400,932],[437,935],[462,900],[480,871],[490,845]]},
 {id:'river-village-road',points:[[437,935],[468,956],[512,977],[552,993],[583,1004],[619,990],[641,1009],[657,1047],[685,1072],[714,1075],[720,1060],[718,1036]],bridges:[10]},
 {id:'south-cross',points:[[241,1173],[281,1160],[310,1150],[350,1153],[389,1160],[423,1169],[457,1166],[501,1159],[545,1156],[585,1145],[610,1150],[625,1126],[666,1107],[714,1090],[758,1107],[810,1127],[842,1129],[888,1138],[916,1139]]},
 {id:'river-north-bridge-path',points:[[733,817],[733,861],[748,891],[752,907],[750,923],[748,936],[754,944],[758,951],[751,968],[741,984],[725,1006],[721,1022],[718,1036]],bridges:[11]},
 {id:'river-bridge-link',points:[[714,1075],[714,1090]]},
 {id:'south-central-road',points:[[610,1150],[628,1184],[652,1215],[668,1234],[651,1266],[637,1298],[624,1330]]},
 {id:'south-factory-access',points:[[258,1330],[300,1345],[341,1348],[385,1358],[428,1372],[462,1380],[503,1376],[547,1367],[589,1353],[624,1330],[663,1307],[700,1292],[747,1296],[792,1286],[824,1278],[858,1308],[885,1260],[916,1247]]},
 {id:'east-south-road',points:[[842,1129],[829,1162],[816,1192],[803,1225],[792,1286],[820,1314],[839,1353],[837,1396],[828,1420],[830,1450],[847,1485],[851,1507],[832,1539],[812,1569],[837,1599],[866,1600],[893,1627],[916,1622]]},
 {id:'south-village-access',points:[[309,1602],[350,1584],[390,1575],[425,1576],[451,1584],[488,1593],[521,1590],[546,1582],[580,1583],[620,1574],[660,1558],[701,1546],[742,1535],[781,1551],[812,1569]]},
 {id:'south-woodland-road',points:[[624,1330],[612,1360],[631,1388],[656,1413],[671,1437],[657,1471],[631,1492],[610,1520],[598,1548],[580,1583]]},
]
// Eastern trunk and seven access roads follow the revised atlas centerlines.
// The two northern access definitions retain legacy compatibility pending a full road survey.
traces.push({"id":"enemy-rear-trunk","points":[[1219,0],[1153,124],[1150,132],[1117,223],[1114,259],[1108,323],[1114,416],[1106,435],[1101,515],[1092,557],[1077,579],[1083,629],[1108,695],[1119,744],[1110,802],[1090,844],[1083,864],[1074,912],[1081,974],[1083,995],[1087,1033],[1102,1085],[1101,1097],[1102,1146],[1087,1202],[1078,1239],[1070,1260],[1067,1310],[1081,1365],[1081,1371],[1111,1440],[1139,1511],[1152,1564],[1157,1611],[1154,1618],[1165,1676],[1175,1717]],"bridges":[18]})
traces.push({"id":"enemy-access-3","points":[[848,497],[872,489],[895,481],[916,474],[941,464],[965,454],[988,446],[1008,439],[1030,434],[1050,432],[1071,434],[1106,435]]})
traces.push({"id":"enemy-access-4","points":[[848,646],[859,646],[870,644],[890,641],[910,640],[929,641],[946,640],[958,638],[968,634],[977,626],[986,619],[997,612],[1005,605],[1011,600],[1020,593],[1034,582],[1047,576],[1060,569],[1075,564],[1092,557]]})
traces.push({"id":"enemy-access-5","points":[[851,875],[864,874],[878,871],[890,871],[904,876],[918,879],[933,876],[951,870],[974,862],[995,854],[1012,849],[1030,849],[1050,854],[1069,851],[1080,846],[1090,844]]})
traces.push({"id":"enemy-access-6","points":[[810,1127],[816,1117],[820,1107],[841,1103],[860,1097],[874,1088],[884,1075],[901,1066],[915,1059],[935,1059],[950,1061],[972,1067],[990,1073],[1013,1077],[1035,1079],[1056,1082],[1075,1085],[1102,1085]]})
traces.push({"id":"enemy-access-7","points":[[858,1308],[876,1302],[890,1294],[904,1289],[916,1285],[939,1285],[957,1285],[973,1280],[990,1270],[1007,1261],[1024,1251],[1040,1240],[1054,1236],[1067,1236],[1078,1239]]})
traces.push({"id":"enemy-access-8","points":[[847,1485],[862,1480],[875,1470],[890,1466],[904,1462],[916,1457],[935,1448],[951,1435],[972,1421],[991,1412],[1008,1406],[1025,1397],[1040,1387],[1055,1377],[1070,1368],[1081,1365]]})
traces.push({"id":"enemy-access-9","points":[[837,1599],[848,1602],[858,1610],[873,1614],[885,1617],[900,1623],[916,1630],[936,1637],[955,1642],[974,1645],[990,1647],[1006,1643],[1018,1636],[1028,1624],[1033,1607],[1035,1593],[1035,1582],[1052,1586],[1073,1592],[1096,1597],[1120,1602],[1140,1607],[1157,1611]]})
traces.push({"id":"enemy-access-legacy-132","points":[[874,132],[980,132],[1150,132]]})
traces.push({"id":"enemy-access-legacy-259","points":[[850,259],[980,259],[1114,259]]})
// At a 15 km front, existing district roads become the inner rear route.
traces.push({id:'inner-blue-trunk',points:[[419,572],[419,641],[429,661],[436,710],[440,765],[447,820],[490,845],[453,876],[437,935],[441,970],[445,1020],[450,1060],[455,1100],[459,1144]],bridges:[5,8]})
traces.push({id:'inner-red-trunk',points:[[1011,572],[1011,600],[1002,650],[1000,720],[1006,780],[1012,849],[1006,920],[1009,982],[1013,1077],[1010,1144]],bridges:[7]})
const nodes:WorldRoadNode[]=[],edges:WorldRoadEdge[]=[],ids=new Map<string,number>()
function node(p:Pixel){const key=p.join(',');let id=ids.get(key);if(id===undefined){id=nodes.length;nodes.push({id,...normalizedWorldPoint(...p)});ids.set(key,id)}return id}
for(const trace of traces)for(let i=1;i<trace.points.length;i++){const a=node(trace.points[i-1]),b=node(trace.points[i]);edges.push({a,b,length:worldDistance(nodes[a],nodes[b]),road:trace.id,bridge:trace.bridges?.includes(i-1)??false})}
const adjacency:Map<number,Array<{to:number;length:number;edge:number}>>=new Map(nodes.map(n=>[n.id,[]]))
edges.forEach((edge,i)=>{adjacency.get(edge.a)!.push({to:edge.b,length:edge.length,edge:i});adjacency.get(edge.b)!.push({to:edge.a,length:edge.length,edge:i})})
export const worldRoadGraph={nodes,edges,adjacency}
const accessPixels:Record<'blue'|'red',Pixel[]>={blue:[[547,99],[547,338],[548,503],[551,582],[553,831],[552,993],[545,1156],[547,1367],[546,1582]],red:[[874,132],[850,259],[848,497],[848,646],[851,875],[810,1127],[858,1308],[847,1485],[837,1599]]}
export function districtAccess(index:number,side:'blue'|'red'='blue',count=9):WorldPoint{return normalizedWorldPoint(...accessPixels[side][canonicalIndex(index,count)])}
export function projectOntoRoad(p:WorldPoint,filter?:(edge:WorldRoadEdge)=>boolean){let best:{point:WorldPoint;edge:number;t:number;distance:number}|null=null;for(let i=0;i<edges.length;i++){const edge=edges[i];if(filter&&!filter(edge))continue;const a=nodes[edge.a],b=nodes[edge.b],dx=(b.x-a.x)*WORLD_DEPTH,dy=(b.y-a.y)*WORLD_LENGTH,t=Math.max(0,Math.min(1,(((p.x-a.x)*WORLD_DEPTH*dx)+((p.y-a.y)*WORLD_LENGTH*dy))/(dx*dx+dy*dy))),point={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t},distance=worldDistance(p,point);if(!best||distance<best.distance)best={point,edge:i,t,distance}}return best!}
export function rearAnchor(index:number,count=9,side:'blue'|'red'='blue',layout:1|2=1):WorldPoint{return projectOntoRoad({x:layout===2&&count===3?(side==='blue'?.48:1.1):side==='blue'?.25:1.27,y:(canonicalIndex(index,count)+.5)/9},e=>e.road===(layout===2&&count===3?(side==='blue'?'inner-blue-trunk':'inner-red-trunk'):side==='blue'?'rear-trunk':'enemy-rear-trunk')).point}
function endpoint(value:RoadEndpoint|WorldPoint,count:number,layout:1|2){return 'kind'in value?(value.kind==='rear'?rearAnchor(value.index,count,value.side,layout):districtAccess(value.index,value.side,count)):value}
/** Projection remains on the actual road; no fabricated straight-line connector is inserted. */
export function routeAlongRoads(from:RoadEndpoint|WorldPoint,to:RoadEndpoint|WorldPoint,count=9,layout:1|2=1):WorldPoint[]{
 const bounds=worldViewBounds(count),within=(p:WorldPoint)=>p.x>=bounds.x-1e-6&&p.x<=bounds.x+bounds.width+1e-6&&p.y>=bounds.y-1e-6&&p.y<=bounds.y+bounds.height+1e-6
 const allowed=(e:WorldRoadEdge)=>layout===1?!e.road.startsWith('inner-'):within(nodes[e.a])&&within(nodes[e.b])
 const start=projectOntoRoad(endpoint(from,count,layout),allowed),finish=projectOntoRoad(endpoint(to,count,layout),allowed);if(start.edge===finish.edge)return [start.point,finish.point]
 const size=nodes.length,d=Array(size).fill(Infinity) as number[],previous=Array(size).fill(-1) as number[],settled=new Set<number>(),a=edges[start.edge],b=edges[finish.edge]
 d[a.a]=worldDistance(start.point,nodes[a.a]);d[a.b]=worldDistance(start.point,nodes[a.b])
 while(settled.size<size){let current=-1;for(let i=0;i<size;i++)if(!settled.has(i)&&(current<0||d[i]<d[current]))current=i;if(current<0||!Number.isFinite(d[current]))break;settled.add(current);for(const link of adjacency.get(current)!){if(!allowed(edges[link.edge]))continue;const next=d[current]+link.length;if(next<d[link.to]){d[link.to]=next;previous[link.to]=current}}}
 const end=d[b.a]+worldDistance(nodes[b.a],finish.point)<=d[b.b]+worldDistance(nodes[b.b],finish.point)?b.a:b.b
 if(!Number.isFinite(d[end]))return []
 const ids:number[]=[];for(let cursor=end;cursor>=0;cursor=previous[cursor])ids.push(cursor);ids.reverse()
 return [start.point,...ids.map(id=>({x:nodes[id].x,y:nodes[id].y})),finish.point].filter((p,i,all)=>i===0||worldDistance(p,all[i-1])>1e-8)
}
export function routeLength(points:WorldPoint[]){return points.reduce((total,p,i)=>total+(i?worldDistance(points[i-1],p):0),0)}
export function pointAlongRoute(points:WorldPoint[],progress:number):WorldPoint{if(!points.length)throw new Error('An empty road route has no position');let remaining=routeLength(points)*Math.max(0,Math.min(1,progress));for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],length=worldDistance(a,b);if(remaining<=length){const t=length?remaining/length:0;return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}}remaining-=length}return points[points.length-1]}
export interface WorldGate {point:WorldPoint;row:number;from:{col:9;row:number};to:{col:0;row:number};road:string;edge:number}
/** Both sides of every gate are the SAME geographic boundary intersection. */
export function pairedGates(boundary:number,count=9):WorldGate[]{const canonical=canonicalIndex(boundary,count),y=canonical/9,found:WorldGate[]=[];edges.forEach((edge,index)=>{const a=nodes[edge.a],b=nodes[edge.b];if((a.y<y&&b.y>=y)||(b.y<y&&a.y>=y)){const t=(y-a.y)/(b.y-a.y),x=a.x+(b.x-a.x)*t;if(x<FRONT_SPLIT||x>1)return;const row=Math.max(0,Math.min(19,Math.floor(20-(x-FRONT_SPLIT)/(1-FRONT_SPLIT)*20)));if(found.some(g=>g.row===row))return;found.push({point:{x,y},row,from:{col:9,row},to:{col:0,row},road:edge.road,edge:index})}});return found.sort((a,b)=>b.row-a.row)}
/** Audit material: pixels retained so a reviewer can compare each road with the atlas. */
export const roadTracePixels=traces

export type WorldView='blue'|'red'|'full'
export function worldViewBounds(count:number,view:WorldView='full'){
 const fullWidth=count*10/WORLD_DEPTH,left=.77-fullWidth/2,right=.77+fullWidth/2
 const x=view==='red'?.54:left,end=view==='blue'?1:right
 return {x,y:(9-count)/18,width:end-x,height:count/9}
}
/** A cell has the same screen size on both axes, even in a tall phone viewport. */
export function worldProjection(count:number,w:number,h:number,view:WorldView='full'){
 const b=worldViewBounds(count,view),scale=Math.min(w/(b.width*WORLD_DEPTH),h/(b.height*WORLD_LENGTH))
 return {bounds:b,left:(w-b.width*WORLD_DEPTH*scale)/2,top:(h-b.height*WORLD_LENGTH*scale)/2,width:b.width*WORLD_DEPTH*scale,height:b.height*WORLD_LENGTH*scale}
}
export function projectWorld(p:WorldPoint,count:number,w:number,h:number,view:WorldView='full'){
 const f=worldProjection(count,w,h,view),x=(p.x-f.bounds.x)/f.bounds.width,y=(p.y-f.bounds.y)/f.bounds.height
 // The red tactical view reflects depth but retains its column axis. Reflect
 // the overview's length axis too, so both views preserve the same flanks.
 return {x:f.left+x*f.width,y:f.top+(view==='red'?1-y:y)*f.height}
}
export function unprojectWorld(p:WorldPoint,count:number,w:number,h:number,view:WorldView='full'){
 const f=worldProjection(count,w,h,view),x=(p.x-f.left)/f.width,y=(p.y-f.top)/f.height
 return {x:f.bounds.x+x*f.bounds.width,y:f.bounds.y+(view==='red'?1-y:y)*f.bounds.height}
}
