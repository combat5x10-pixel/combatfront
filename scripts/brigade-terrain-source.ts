import type { MapCell, MapDefinition, MapEdge, TerrainKnowledge } from '../src/core/maps/types'

// Artist-authored geography in tactical grid coordinates (x 0..10, y 0..20).
// The same feature plan is used by the production art briefs. It is deliberately
// not inferred from vegetation-coloured pixels. Runtime loads precomputed cells.
type Point = readonly [number, number]
type Kind = 'forest' | 'orchard' | 'ruins' | 'buildings' | 'industrial' | 'rough' | 'wet' | 'water' | 'road'
type Shape = { kind: Kind; points?: readonly Point[]; radius?: number; polygon?: readonly Point[]; oval?: readonly [number,number,number,number]; strength?: number; label: string }
type Height = { x:number; y:number; rx:number; ry:number; metres:number; relief: 'ridge'|'spoil-tip'|'pit'|'gully'; label:string }
type Barrier = { kind: MapEdge['barrier']; points: readonly Point[]; gates?: {point: Point; kind:'bridge'|'ford'|'crossing'; radius:number}[] }
export interface DistrictLayout {
  index: number; name:string; description:string; roads: readonly (readonly Point[])[];
  shapes: Shape[]; heights: Height[]; barriers?: Barrier[];
  edgeRoads: {left: readonly [number,number]; right: readonly [number,number]};
}

const oval=(kind:Kind,x:number,y:number,rx:number,ry:number,label:string,strength=1):Shape=>({kind,oval:[x,y,rx,ry],label,strength})
const band=(kind:Kind,points:readonly Point[],radius:number,label:string,strength=1):Shape=>({kind,points,radius,label,strength})
const polygon=(kind:Kind,points:readonly Point[],label:string,strength=1):Shape=>({kind,polygon:points,label,strength})
const mound=(x:number,y:number,rx:number,ry:number,metres:number,relief:Height['relief'],label:string):Height=>({x,y,rx,ry,metres,relief,label})
export const DISTRICT_LAYOUTS: readonly DistrictLayout[] = [
  // Coordinates below were audited against final sector-01.png and sector-02.png.
  {index:0,name:'Верхний водосбор',description:'Карьерное озеро, сосновые высоты, насосная станция и дачный посёлок',edgeRoads:{left:[2.75,17],right:[2.8,17]},
    roads:[[[0,2.75],[2.6,2.15],[5.6,2.4],[10,2.8]],[[0,17],[5.2,16.5],[10,17]],[[5.6,0],[5.55,3],[5.9,9],[5.5,13],[5.2,16.5],[5.8,20]],[[.1,13.8],[3,13.5],[5.5,14.4]],[[5.9,8.8],[7.2,8.2],[8.7,7.3],[9.5,7.7],[7.7,6.5],[8.2,5.2],[9.3,4.8]]],
    shapes:[oval('forest',.7,7.5,2,4.9,'Сосновый водосбор'),oval('forest',8,11.6,1.7,3,'Сосновая высота'),oval('wet',3.8,6.2,2,2.9,'Заболоченный берег'),polygon('water',[[2.8,3.5],[3.4,3.6],[3.7,4.2],[4.7,4.5],[4.8,5.1],[4.7,5.5],[5.5,6.6],[5.4,8.1],[4.6,8.8],[3.5,8.5],[3.1,7.6],[2.1,7.2],[2.1,6.5],[1.8,5.6],[2.5,4.6],[2.7,4.4]],'Карьерное озеро'),oval('water',.25,7.8,.3,.4,'Лесной пруд'),oval('rough',8.1,6.7,1.9,2.2,'Меловой карьер'),oval('industrial',5,9.8,.85,1,'Насосная станция'),oval('buildings',3,13.9,1.2,1.4,'Дачный посёлок'),band('forest',[[0,10.4],[1.4,10.8],[2.1,12],[3.1,11.7]],.45,'Лесная пойма'),band('water',[[0,10.4],[1.4,10.8],[2.1,12],[3.1,11.7]],.1,'Лесной ручей'),band('forest',[[6.4,3.5],[8.5,3.3],[9.8,3.7]],.45,'Лесополоса')],
    heights:[mound(8.5,6.2,1.3,2,42,'ridge','Карьерная бровка'),mound(3.8,6.2,1.8,2.7,-23,'pit','Затопленная выработка'),mound(8,11.6,1.7,3,26,'ridge','Сосновая высота')],
    barriers:[{kind:'steep-slope',points:[[7.5,5.6],[8.2,6],[9.2,6.2]],gates:[{point:[8,5.9],kind:'crossing',radius:.4}]}]},
  {index:1,name:'Кирпичный завод',description:'Два террикона, заброшенный завод, разрушенный посёлок и речная пойма',edgeRoads:{left:[3.45,16.1],right:[4.45,16.05]},
    roads:[[[0,3.45],[1.5,3.2],[3.5,3.65],[4.7,3.7],[6,4.4],[10,4.45]],[[0,16.1],[2.4,16.35],[5.3,17.15],[6.6,16.65],[10,16.05]],[[7.1,0],[7,5],[6.9,9],[7,13],[6.8,17],[6.8,20]],[[1.2,9],[1.1,11.5],[1.1,13],[2.2,16.3]],[[1.4,7.3],[3.5,7.3],[5.8,6],[6.9,5.2]],[[3.9,8.8],[4.8,9.8],[6.9,10.7]]],
    shapes:[oval('rough',3.25,6.2,1.2,1.05,'Северный террикон'),oval('rough',4.15,8.15,1.1,1.05,'Южный террикон'),oval('industrial',6.05,8.15,1.05,1.7,'Кирпичный завод'),oval('ruins',2.5,10,1.3,1.65,'Разрушенный посёлок'),oval('water',1.16,1.5,.42,.57,'Северный пруд'),polygon('water',[[7.6,11],[8,10.6],[8.4,10.75],[8.55,11.6],[9,12],[8.9,12.35],[8.2,12.55],[7.8,12.35],[7.6,11.6]],'Затопленный карьер'),oval('rough',8.6,10,1,1.5,'Скальная выработка'),oval('forest',8.8,3.2,1.55,2.8,'Северо-восточный лес'),oval('forest',4.5,12.8,1.3,1.65,'Лесная пойма'),band('wet',[[0,10.5],[.5,11.2],[.3,12.3],[1.2,12.9],[1.8,14.1],[3,14.5],[3.7,14.3],[4.8,14.9],[5.4,14.5],[6.2,13.7],[7.2,14.1],[7.8,15],[8.7,14.9],[9.4,15.2],[10,14.5]],.4,'Речная пойма'),band('water',[[0,10.5],[.5,11.2],[.3,12.3],[1.2,12.9],[1.8,14.1],[3,14.5],[3.7,14.3],[4.8,14.9],[5.4,14.5],[6.2,13.7],[7.2,14.1],[7.8,15],[8.7,14.9],[9.4,15.2],[10,14.5]],.16,'Река в пойме'),oval('forest',.7,18.5,1,1.6,'Юго-западная посадка')],
    heights:[mound(3.25,6.2,1,1,51,'spoil-tip','Северный террикон'),mound(4.15,8.15,1,1,40,'spoil-tip','Южный террикон'),mound(8.3,11.8,1.1,1.5,-19,'pit','Затопленная выработка'),mound(8.6,10,1,1.5,28,'ridge','Скальная бровка'),mound(4.5,14,4,1.6,-15,'gully','Речная пойма')],
    barriers:[{kind:'river',points:[[0,10.5],[.5,11.2],[.3,12.3],[1.2,12.9],[1.8,14.1],[3,14.5],[3.7,14.3],[4.8,14.9],[5.4,14.5],[6.2,13.7],[7.2,14.1],[7.8,15],[8.7,14.9],[9.4,15.2],[10,14.5]],gates:[{point:[1.1,12.82],kind:'bridge',radius:.65},{point:[7,14.02],kind:'bridge',radius:.7}]}]},
  // Final-image audit: the flooded quarry occupies C7..F11, not the smaller draft oval.
  {index:2,name:'Затопленный карьер',description:'Карьерное озеро, известняковые уступы, дробильный цех и сады',edgeRoads:{left:[4.65,16.1],right:[5.8,17.15]},
    roads:[[[0,4.65],[2.8,4],[5.2,4.85],[6.4,4.85],[8,5.6],[10,5.8]],[[0,16.1],[1.5,16.2],[4,15.7],[6,16.25],[8.5,17.1],[10,17.15]],[[6.7,0],[6.4,4.8],[6.3,7],[6.4,9],[5.8,11.8],[6,16],[6.3,20]],[[0,9],[1.4,9.3],[1.2,6.6],[3.5,6],[5,6.25],[6.3,7.5],[5.2,7.8],[6.3,8.5],[5.7,9.3],[5.4,10.4],[3.5,10.8],[1.5,10]],[[1.2,12],[3.2,11.5],[5.8,11.1],[8,10.8],[10,10.3]]],
    shapes:[oval('rough',3.6,8.15,2.85,2.8,'Известняковые уступы'),polygon('water',[[3.5,6.4],[4.2,6.6],[4.8,7],[5.6,7.2],[4.7,7.6],[5.4,8.6],[5,9],[4.6,9.7],[4.2,9.75],[4,10.4],[3.3,10.55],[3,9.8],[2.5,9.9],[2.2,9.3],[2.2,8.8],[1.9,8.3],[2.5,7.8],[2,7.3],[2.25,6.9],[3.2,6.8]],'Затопленный карьер'),oval('industrial',7.5,9.4,1.2,1.2,'Дробильный цех'),oval('orchard',2.1,13.1,1.3,1.8,'Шахтёрские сады'),oval('forest',7.8,12.8,2.1,1.35,'Южная лесная балка'),oval('forest',.7,2,1.35,2.5,'Северо-западный лес'),oval('forest',9.3,18.8,1.6,1.6,'Юго-восточный лес'),oval('rough',8,4.4,1.15,1.25,'Каменная высота'),oval('buildings',2.5,4,.8,1,'Северный посёлок'),oval('buildings',3.9,13.8,.65,1.2,'Садовый посёлок')],
    heights:[mound(3.6,8.5,1.7,2.3,-32,'pit','Чаша карьера'),mound(5.3,7.5,.8,2,28,'ridge','Известняковая бровка'),mound(8,4.4,1.15,1.25,29,'ridge','Каменная высота')],
    barriers:[{kind:'steep-slope',points:[[1.8,6.4],[3,6.1],[4.8,6.3],[5.8,7]],gates:[{point:[3.5,6.18],kind:'crossing',radius:.6}]},{kind:'steep-slope',points:[[5.8,8],[5.8,9.8]],gates:[{point:[5.8,9.2],kind:'crossing',radius:.6}]}]},
  {index:3,name:'Сортировочная',description:'Грузовые пути, разрушенная углеобогатительная фабрика и рабочие кварталы',edgeRoads:{left:[4.5,15.4],right:[4.8,17.6]},
    roads:[[[0,4.5],[1.5,4.2],[2.8,4],[5.3,4.85],[7,5],[8.5,4.85],[10,4.95]],[[0,15.4],[1.5,15.8],[2.5,15.75],[4.5,16.55],[6.7,16.55],[8,17.2],[10,17.6]],[[0,15.4],[4.5,9.7],[6,7.4],[10,5]],[[4.4,5],[4.1,8],[4,11],[4.3,12.2]],[[8.6,8.5],[8.1,11.3],[8.2,13.2],[7.3,15],[6.7,16.55]]],
    shapes:[oval('industrial',4.7,8.5,.95,3.7,'Сортировочные пути'),oval('ruins',7.2,9.3,1.35,1.8,'Руины обогатительной фабрики'),oval('rough',3,7.8,.8,2.1,'Старая породная насыпь'),oval('rough',7.9,8.45,.55,.6,'Малый террикон'),oval('wet',1.55,10.9,.8,.75,'Сырой отстойник'),oval('water',1.55,10.9,.5,.47,'Пруд отстойника'),oval('buildings',7.5,13.2,1.25,1.55,'Рабочий квартал'),oval('forest',.8,2.5,1.7,1.65,'Северная посадка'),oval('forest',7,2.2,1.2,1.2,'Северо-восточный лес'),band('forest',[[3.2,12.3],[4,13.7],[4.5,15]],.55,'Заросшая балка'),oval('forest',1.2,18.5,1.4,1.7,'Лесной тыл'),oval('forest',9,14.5,.95,2.5,'Восточная посадка')],
    heights:[mound(3,7.8,.8,2.1,33,'spoil-tip','Старая породная насыпь'),mound(4.7,8.5,1.1,3.7,10,'ridge','Железнодорожная насыпь'),mound(7.9,8.45,.55,.6,37,'spoil-tip','Малый террикон'),mound(3.8,13.7,.8,2,-15,'gully','Заросшая балка')],
    barriers:[{kind:'ravine',points:[[3.1,12.5],[3.7,13.5],[4.3,15.1]],gates:[{point:[3.8,14],kind:'crossing',radius:.6}]}]},
  {index:5,name:'Лесная балка',description:'Речная балка с двумя мостами, руины фермы и небольшая шахта',edgeRoads:{left:[3.2,15.5],right:[3.4,15.2]},
    roads:[[[0,3.2],[1.3,3.35],[3.2,3.05],[4.4,3.2],[7.2,3.2],[7.8,3.35],[10,3.4]],[[0,15.5],[1.6,15.8],[3.2,15.65],[5.6,15.2],[7.5,15.3],[9,15.1],[10,15.2]],[[2,0],[2.4,1],[2.2,3.2],[2.4,6],[2,8.8],[2.5,12],[2.7,15.8],[2.6,20]],[[7.8,0],[7.7,4.3],[7,7],[7.7,10.5],[7.7,15.2],[7,20]],[[2.35,11.5],[4.7,12.3],[7.7,12.1]],[[2.4,5.1],[4.2,5.4],[4.6,5.8],[7.1,5.4],[9.3,5.8],[8.2,6.5],[7.3,7]]],
    shapes:[band('forest',[[0,7.5],[1.6,8.7],[3.1,8.7],[3.8,9.5],[5.8,10.1],[7.7,10.5],[8.8,10.7],[9.2,10.9],[10,11.2]],.9,'Лесная балка'),band('wet',[[0,7.5],[1.6,8.7],[3.1,8.7],[3.8,9.5],[5.8,10.1],[7.7,10.5],[8.8,10.7],[9.2,10.9],[10,11.2]],.3,'Сырая пойма'),band('water',[[0,7.5],[1.6,8.7],[3.1,8.7],[3.8,9.5],[5.8,10.1],[7.7,10.5],[8.8,10.7],[9.2,10.9],[10,11.2]],.12,'Ручей в балке'),oval('ruins',4.5,12.3,1.2,.85,'Руины каменной фермы'),oval('rough',8.6,5.9,1.25,1.7,'Карьерная высота'),oval('industrial',3.55,4.6,1.1,1.1,'Малая шахта'),oval('rough',3.55,4.9,.7,.55,'Шахтный террикон'),oval('forest',5.1,6.4,1,1.15,'Сосновый участок'),oval('forest',1,12.7,1.1,1.8,'Лес на западном склоне'),oval('forest',8.8,17.8,1.1,1.8,'Лес на южном склоне'),oval('buildings',2.8,15.8,1.05,1.25,'Южный посёлок')],
    heights:[mound(4.7,9.7,4.9,1.9,-27,'gully','Речная балка'),mound(8.6,5.9,1.15,1.4,31,'ridge','Карьерная высота'),mound(3.55,4.9,.7,.55,38,'spoil-tip','Шахтный террикон'),mound(4.5,12.3,1.5,1.7,15,'ridge','Фермерская высота')],
    barriers:[{kind:'river',points:[[0,7.5],[1.6,8.7],[3.1,8.7],[3.8,9.5],[5.8,10.1],[7.7,10.5],[8.8,10.7],[9.2,10.9],[10,11.2]],gates:[{point:[2.05,8.7],kind:'bridge',radius:.7},{point:[7.7,10.5],kind:'bridge',radius:.7}]}]},
  {index:6,name:'Меловой уступ',description:'Меловая гряда, сухой карьер, степь и обходы скальных уступов',edgeRoads:{left:[3.4,15.2],right:[3.4,16]},
    roads:[[[0,3.4],[2,3.7],[3.5,4.2],[5,4.2],[6.5,3.9],[8,4.1],[10,3.4]],[[0,15.2],[2,15.8],[3.5,16.6],[5,16.1],[6.7,16.1],[8,16.2],[10,16]],[[4.2,4.2],[4.5,5.7],[4,6.9],[6.3,7.4],[7,8.5],[6.8,10.7],[5.7,11.3],[5.2,13],[4.6,16.2]],[[3,8.4],[3.8,9.3],[5,9.2],[6.7,10.7]],[[7.9,4],[8.2,6],[8,8.5],[7.8,9.5],[9.1,10.3]]],
    shapes:[oval('rough',5,9,2.5,2.4,'Сухой карьер'),band('rough',[[2.6,5],[4,5.7],[5.8,6.4],[8,8.5]],.65,'Меловая гряда'),oval('ruins',3.25,12.1,1.05,.8,'Разрушенный хутор'),oval('forest',8.8,10.6,1.5,3.7,'Лесная долина'),oval('forest',9.2,5.6,.9,1.9,'Восточная лесная полоса'),oval('buildings',1.3,16,1,1.2,'Южный хутор'),oval('buildings',9,16.5,.8,.75,'Восточный хутор'),oval('buildings',1.1,1.8,.75,.9,'Северный хутор'),band('orchard',[[.5,8],[1.2,10],[.8,13]],.2,'Степная лесополоса')],
    heights:[mound(6.5,7,.95,2.2,51,'ridge','Меловая гряда'),mound(5,9,2,1.8,-24,'pit','Сухой карьер'),mound(8.8,10.6,1.2,3,-17,'gully','Лесная долина')],
    barriers:[{kind:'steep-slope',points:[[3,7],[4.5,7.5],[6,8],[7.8,8.8]],gates:[{point:[4.2,7.4],kind:'crossing',radius:.7},{point:[6.6,8.3],kind:'crossing',radius:.7}]},{kind:'steep-slope',points:[[3,9.1],[4,9.2],[5.5,10.4],[6.5,10.8]],gates:[{point:[4,9.2],kind:'crossing',radius:.55},{point:[6.5,10.8],kind:'crossing',radius:.55}]}]},
  {index:7,name:'Шахтёрское озеро',description:'Озеро среди леса, руины рабочего посёлка и старые терриконы',edgeRoads:{left:[2.8,16.9],right:[2.8,17]},
    roads:[[[0,2.8],[2,3.3],[4,3.95],[5.5,4.1],[7.5,3.5],[10,2.8]],[[0,16.9],[3,16.3],[5.5,16.1],[7.5,16.65],[10,17]],[[5.5,4.1],[5.7,6],[5.7,8],[5.3,11.2],[5.6,15.9]],[[5.6,7.5],[6.8,7.1],[8.5,7.1],[9,6.7]],[[5.3,11.2],[6.6,10.9],[8.1,11.1],[9.3,12],[9.3,13],[7.8,14],[6.7,13],[6.6,11.7]],[[1.9,4],[1.5,6],[1.5,9],[2.3,10.6],[4,10.5],[5.3,11.2]]],
    shapes:[oval('forest',1.6,8.3,1.7,3.4,'Лес вокруг шахтного озера'),oval('forest',3.9,5.8,1.4,1.45,'Северная озёрная роща'),oval('wet',3.5,7.8,1.8,2.4,'Затопленный берег'),polygon('water',[[2.15,5.6],[2.8,5.6],[3.4,6.1],[4.1,6.2],[4.5,6.9],[4.2,7.5],[4.8,8.3],[5.1,9],[4.7,9.6],[4.2,9.7],[4,10],[3.7,9.7],[3.5,9],[2.8,8.7],[2.8,8.1],[2.9,7.4],[2.4,7],[2.2,6.5],[1.9,6.1]],'Шахтёрское озеро'),oval('ruins',7.3,8.9,1.8,2.25,'Руины рабочего посёлка'),oval('rough',7.7,5.8,1.4,1.15,'Северный террикон'),oval('rough',8.1,12.3,1.25,1.2,'Южный террикон'),oval('orchard',2.3,11.8,1.2,.85,'Заросшие сады'),oval('buildings',1.4,16.7,1,.8,'Западный посёлок'),oval('buildings',8.8,17.2,.9,.8,'Восточный посёлок')],
    heights:[mound(3.5,7.8,1.8,2.4,-24,'pit','Затопленная шахта'),mound(7.7,5.8,1.25,1,44,'spoil-tip','Северный террикон'),mound(8.1,12.3,1.1,1,38,'spoil-tip','Южный террикон')],
    barriers:[{kind:'steep-slope',points:[[7.2,5.2],[8.1,5.1],[8.6,5.7]],gates:[]}]},
  {index:8,name:'Степной разъезд',description:'Балочная степь, железнодорожный тупик, малая шахта и разбитый хутор',edgeRoads:{left:[2.65,16.25],right:[2.6,16.25]},
    roads:[[[0,2.65],[2,3.2],[4,3.3],[5.8,3.65],[7.3,3.5],[10,2.6]],[[0,16.25],[1.4,16.1],[4.5,16.7],[7,16.7],[10,16.25]],[[6.7,0],[7.3,3.5],[7.5,6.8],[7,9.2],[6.3,12.3],[6.3,15.5],[6.5,20]],[[8.8,0],[9.2,3],[9,6.5],[8.9,10],[8.4,13],[7.8,15],[7.6,18],[7.4,20]],[[1.2,5.7],[3.2,6.6],[4.7,8.2],[5.8,8.8],[7.2,8.6]],[[2.1,8.5],[4,10],[5.5,10.8],[6.3,12.3]]],
    shapes:[band('rough',[[2.7,6.5],[3.2,7.8],[4.7,9],[5.8,10.2],[6.3,12]],.6,'Степная балка'),band('forest',[[2.7,6.5],[3.2,7.8],[4.7,9],[5.8,10.2],[6.3,12]],.24,'Лес в балке'),band('rough',[[4.7,5.9],[5.8,8.1],[5.8,10.2]],.4,'Боковая балка'),band('forest',[[4.7,5.9],[5.8,8.1],[5.8,10.2]],.22,'Лес в боковой балке'),oval('industrial',8.1,8.7,1,2.1,'Разъезд и малая шахта'),oval('rough',7.6,11.8,1.1,1.05,'Степной террикон'),oval('wet',2.5,11,1,.95,'Влажная котловина'),oval('water',2.5,11,.75,.8,'Степной пруд'),oval('ruins',2.85,4.45,1.1,1.1,'Разбитый хутор'),oval('buildings',1,12.5,.9,1.1,'Приозёрный хутор'),oval('buildings',8.5,16.7,.6,1,'Степной посёлок'),band('orchard',[[.1,9],[1.5,9.3],[2.1,10]],.25,'Хуторские сады'),band('forest',[[.3,18],[2.7,18.2],[5,18.1]],.16,'Полезащитная посадка')],
    heights:[mound(4.5,9,1.2,3,-27,'gully','Степная балка'),mound(7.6,11.8,.95,1,45,'spoil-tip','Степной террикон'),mound(2.5,11,1.2,1.2,-13,'pit','Котловина пруда')],
    barriers:[{kind:'ravine',points:[[2.7,6.5],[3.2,7.8],[4.7,9],[5.8,10.2],[6.3,12]],gates:[{point:[3.2,7.8],kind:'crossing',radius:.65},{point:[5.8,10.2],kind:'crossing',radius:.65}]}]},

]

// Additional visible woodland bands audited from the final textures. Narrow
// shelterbelts stay fractional; a tiny dark patch never turns a full cell forest.
const woodlandAudit:Record<number,Shape[]>={
  0:[oval('forest',1.5,.8,1.35,1.2,'Северная сосновая опушка'),oval('forest',8.3,.6,1.45,1.1,'Северо-восточная опушка'),oval('forest',.6,18.5,1,1.6,'Лесная окраина')],
  1:[oval('forest',.4,5,1,5,'Западный лес'),oval('forest',3.3,.5,1.1,1.5,'Северная опушка'),oval('forest',9.5,7.5,.75,2,'Восточная лесополоса'),oval('forest',9.1,18.8,1.1,1.5,'Юго-восточная посадка')],
  2:[oval('forest',9.5,1.8,.8,2,'Северо-восточная опушка'),oval('forest',.3,8.5,.85,2.8,'Западная опушка'),oval('forest',.35,17.8,.8,2.2,'Юго-западная опушка')],
  3:[oval('forest',.7,6.7,1.2,1.3,'Западная лесная полоса'),oval('forest',9.6,6.3,.7,2.6,'Восточная лесная полоса')],
  5:[oval('forest',.45,2.8,1.1,3.1,'Северо-западный лес'),oval('forest',9.35,1.3,.9,2.1,'Северо-восточный лес'),oval('forest',.7,18.4,1.2,1.7,'Юго-западный лес'),oval('forest',4.2,19.1,1.2,1.15,'Южная опушка')],
}
for(const layout of DISTRICT_LAYOUTS)layout.shapes.push(...(woodlandAudit[layout.index]??[]))

const known:TerrainKnowledge={elevation:'briefing',surface:'briefing',vegetation:'briefing',structures:'briefing',water:'briefing',road:'briefing',passability:'briefing',cover:'briefing',concealment:'briefing',movement:'briefing',observation:'briefing',communications:'briefing'}
const clamp=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v))
function segmentDistance(x:number,y:number,a:Point,b:Point):number {
  const dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1))
  return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)
}
function lineDistance(x:number,y:number,points:readonly Point[]):number {return Math.min(...points.slice(1).map((p,i)=>segmentDistance(x,y,points[i],p)))}
function contains(shape:Shape,x:number,y:number):boolean {
  if(shape.oval){const[cx,cy,rx,ry]=shape.oval;return ((x-cx)/rx)**2+((y-cy)/ry)**2<=1}
  if(shape.polygon){let inside=false;const p=shape.polygon;for(let i=0,j=p.length-1;i<p.length;j=i++){const[a,b]=p[i],[c,d]=p[j];if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside}return inside}
  return lineDistance(x,y,shape.points!)<=(shape.radius??.1)
}
function sample(layout:DistrictLayout,x:number,y:number) {
  const v={forest:0,orchard:0,ruins:0,buildings:0,industrial:0,rough:0,wet:0,water:0,road:0}
  for(const shape of layout.shapes)if(contains(shape,x,y))v[shape.kind]=Math.max(v[shape.kind],shape.strength??1)
  if(layout.roads.some(points=>lineDistance(x,y,points)<=.065))v.road=1
  // Only visible bridge decks / fords cross water. Roads must not fill lakes.
  if(v.road && layout.barriers?.some(barrier=>barrier.gates?.some(g=>Math.hypot(x-g.point[0],y-g.point[1])<g.radius)))v.water=0
  if(v.water){v.forest=0;v.orchard=0;v.ruins=0;v.buildings=0;v.industrial=0}
  else if(v.road){v.forest*=.12;v.orchard*=.12;v.rough*=.4;v.ruins*=.25;v.industrial*=.4}
  return v
}
function heightAt(layout:DistrictLayout,x:number,y:number):number {
  // One continuous background surface across all adjoining landscapes.
  let h=142+6*Math.sin(y*.35)+5*Math.cos((layout.index*10+x)*.075)
  for(const p of layout.heights)h+=p.metres*Math.exp(-(((x-p.x)/p.rx)**2+((y-p.y)/p.ry)**2))
  return Math.round(h)
}
function createCells(layout:DistrictLayout):MapCell[]{
  return Array.from({length:200},(_,index)=>{
    const col=index%10,row=Math.floor(index/10),count=144
    const sum={forest:0,orchard:0,ruins:0,buildings:0,industrial:0,rough:0,wet:0,water:0,road:0}
    for(let dy=0;dy<12;dy++)for(let dx=0;dx<12;dx++){
      const v=sample(layout,col+(dx+.5)/12,row+(dy+.5)/12)
      for(const key of Object.keys(sum) as (keyof typeof sum)[])sum[key]+=v[key]/count
    }
    const x=col+.5,y=row+.5,center=sample(layout,x,y),forest=sum.forest+.5*sum.orchard,structures=clamp(sum.ruins+sum.buildings+sum.industrial)
    const bridge=layout.barriers?.some(b=>b.gates?.some(g=>g.kind==='bridge'&&Math.hypot(x-g.point[0],y-g.point[1])<=g.radius))??false
    const passable=center.water===0||bridge
    const inside=layout.shapes.filter(s=>contains(s,x,y)),feature=inside.slice().reverse().find(s=>s.kind!=='wet')
    const waterFeature=inside.find(s=>s.kind==='water')
    const peak=layout.heights.filter(p=>((x-p.x)/p.rx)**2+((y-p.y)/p.ry)**2<1.15).sort((a,b)=>Math.abs(b.metres)-Math.abs(a.metres))[0]
    const riverNearby=layout.shapes.some(s=>s.kind==='water'&&s.points&&lineDistance(x,y,s.points)<1)
    const road=sum.road>.012,water=!passable||sum.water>.025?(riverNearby?'river':'pond'):sum.wet>.15?'wetland':'none'
    const relief=!passable?'water':peak?.relief??(sum.wet>.2?'floodplain':'plain')
    const label=!passable?(waterFeature?.label??'Водоём'):peak?.label??feature?.label??(road?'Полевая дорога':'Открытая степь')
    // Mixed squares derive the average terrain burden, while road squares
    // retain a meaningful movement advantage instead of a cosmetic road flag.
    let movement=(1-.25*forest)*(1-.35*structures)*(1-.42*sum.wet)*(1-.22*sum.rough)
    if(road)movement=Math.max(movement,1.08-.13*structures-.1*sum.wet)
    const structure=sum.industrial>.12?'industrial':sum.ruins>.12?'ruins':sum.buildings>.12?'buildings':'none'
    const cover=structures>.45?'strong':forest>.15||structures>.1||sum.rough>.7?'light':'none'
    const elevated=peak&&peak.metres>=25&&((x-peak.x)/peak.rx)**2+((y-peak.y)/peak.ry)**2<.55
    const restricted=forest>.6||structures>.55||(peak?.relief==='gully')
    return {schemaVersion:2,elevationM:heightAt(layout,x,y),label,
      visual:{col,row,label,relief,features:[...new Set(inside.map(s=>s.label))],confidence:'medium',note:'Авторская география; сверена по плану ландшафта'},
      composition:{forest:round(forest),buildings:round(structures),wet:round(Math.max(sum.wet,sum.water)),rough:round(sum.rough),road:round(sum.road)},
      layers:{surface:sum.wet>.4?'waterlogged':sum.rough>.3?'rough':'firm',vegetation:forest>.5?'forest':forest>.04?'sparse':'none',structures:structure,road:road?'road':'none',water,passable,cover,concealment:forest>.55?'strong':forest>.08||structures>.1?'light':'none',observation:elevated?'extended':restricted?'restricted':'normal',communications:elevated?'advantaged':restricted?'restricted':'normal'},
      knowledge:{...known},effects:{movement:passable?round(movement):0,directDamage:round(1-.2*forest-.3*structures-.05*sum.rough),artilleryDamage:round((1-.1*forest)*(1-.25*structures)),obstructionM:round(12*forest+7*structures),construction:round(1+.5*sum.wet+.2*sum.rough+.15*structures)}}
  })
}
const round=(v:number)=>Math.round(v*1000)/1000
function createEdges(layout:DistrictLayout,cells:MapCell[]):MapEdge[]{
  const edges:MapEdge[]=[]
  for(let row=0;row<20;row++)for(let col=0;col<10;col++)for(const[dx,dy]of [[1,0],[0,1]]){
    if(col+dx>=10||row+dy>=20)continue
    for(const barrier of layout.barriers??[]){
      let intersection:Point|undefined
      for(let k=0;k<=48;k++){
        const x=col+.5+dx*k/48,y=row+.5+dy*k/48
        if(lineDistance(x,y,barrier.points)<.045){intersection=[x,y];break}
      }
      if(!intersection)continue
      const [x,y]=intersection,gate=barrier.gates?.find(g=>Math.hypot(g.point[0]-x,g.point[1]-y)<=g.radius)
      edges.push({a:{col,row},b:{col:col+dx,row:row+dy},barrier:barrier.kind,crossing:gate?.kind??null,knowledge:'briefing'})
      if(gate)for(const p of [{col,row},{col:col+dx,row:row+dy}]){
        const cell=cells[p.row*10+p.col]
        cell.layers.passable=true
        cell.layers.road='road'
        if(cell.effects!.movement===0)cell.effects!.movement=.8
        if(!cell.visual!.features.includes(gate.kind==='bridge'?'Мост':gate.kind==='ford'?'Брод':'Проход'))cell.visual!.features.push(gate.kind==='bridge'?'Мост':gate.kind==='ford'?'Брод':'Проход')
      }
      break
    }
  }
  return edges
}
export function createAuthoredDistrict(layout:DistrictLayout,backgroundUrl:string):MapDefinition {
  const cells=createCells(layout),edges=createEdges(layout,cells)
  return {id:`brigade-${layout.index}` as MapDefinition['id'],revision:3,name:`Шахтная окраина · ${layout.name}`,shortName:layout.name,description:layout.description,backgroundUrl,cols:10,rows:20,cells,edges,availability:'training',briefing:`${layout.description}. Дороги связывают соседние районы; высоты дают обзор и преимущество огня, руины и лес — укрытие, вода и обрывы требуют обхода или переправы. Пополнение приходит только по приказу комбрига.`}
}
