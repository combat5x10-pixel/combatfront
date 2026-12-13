"""Terrain audit of the ONE canonical rear atlas; no image editing/output.
Hand-authored geographic landforms + raster composition + shared road graph.
All outputs retain canonical world coordinates and can be regenerated verbatim.
"""
import json, math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
REPO=Path(__file__).resolve().parents[2]
SOURCE=Path(__file__).resolve().parent
ROOT=REPO/'src/game/brigade'
im=Image.open(REPO/'src/assets/brigade/rear.webp').convert('RGB'); pixels=np.array(im).astype(float)
roads=json.loads((SOURCE/'world-road-data.json').read_text()); W,H=im.size; SPLIT=.54; CELLW=W*.46/20; CELLH=H/90
r,g,b=pixels[:,:,0],pixels[:,:,1],pixels[:,:,2]
# The teal river/lake material is distinct; candidate mask is constrained to audited water areas.
def mask_polygons(polygons):
 m=Image.new('L',(W,H)); d=ImageDraw.Draw(m)
 for p in polygons:d.polygon(p,fill=255)
 return np.array(m)>0
water_regions=[[(652,308),(769,308),(775,402),(652,410)],[(747,1285),(828,1285),(834,1410),(726,1420)],[(330,0),(460,0),(470,190),(170,210),(140,110),(170,0)],[(0,432),(110,460),(153,545),(285,532),(366,570),(420,622),(418,710),(481,786),(558,822),(594,918),(652,922),(705,958),(743,1003),(792,955),(847,965),(916,1007),(916,1080),(854,1079),(804,1032),(752,1075),(689,1072),(645,1000),(605,990),(552,981),(519,881),(484,862),(439,825),(382,771),(359,713),(370,649),(341,630),(286,604),(246,602),(203,622),(136,619),(74,585),(31,523),(0,508)]]
water=((b>=g-8)&(b>=r+8)&(g>=r+8))&mask_polygons(water_regions)
forest=(g>r+5)&(g>b+10)&((r+g+b)/3<92)
# Each polygon follows a visible feature in SOURCE pixels. These are world features, not district stamps.
features=[
 {'name':'Северный известняковый карьер','kind':'quarry','center':[845,123],'radius':[65,92],'height':72},
 {'name':'Восточная скальная гряда','kind':'ridge','center':[865,454],'radius':[65,96],'height':54},
 {'name':'Северный террикон','kind':'spoil','center':[598,643],'radius':[46,46],'height':65},
 {'name':'Южный террикон','kind':'spoil','center':[550,697],'radius':[56,45],'height':72},
 {'name':'Террасы шахтного карьера','kind':'quarry','center':[662,754],'radius':[56,53],'height':-30},
 {'name':'Восточные обрывы шахты','kind':'ridge','center':[856,743],'radius':[61,82],'height':67},
 {'name':'Лесистый северный водораздел','kind':'ridge','center':[556,428],'radius':[105,90],'height':34},
 {'name':'Южный каменный уступ','kind':'ridge','center':[852,1222],'radius':[72,78],'height':76},
 {'name':'Обрывы у озера','kind':'ridge','center':[847,1375],'radius':[62,83],'height':65},
 {'name':'Южная гряда','kind':'ridge','center':[843,1550],'radius':[78,74],'height':70},
 {'name':'Равнинная седловина','kind':'gully','center':[570,1085],'radius':[100,62],'height':-22},
]
industrial_polygons=[[(540,570),(696,573),(675,695),(626,797),(517,760),(494,670)],[(797,76),(886,82),(888,180),(810,203)],[(808,1175),(907,1198),(895,1280),(819,1289)],[(792,1490),(904,1504),(897,1594),(807,1610)]]
industrial=mask_polygons(industrial_polygons)
settlements=[(447,192,35,45),(618,81,37,45),(696,138,39,48),(829,277,36,46),(593,457,38,49),(819,556,50,34),(746,872,58,50),(575,989,41,37),(681,1145,50,34),(722,1218,38,43),(622,1342,34,42),(745,1534,36,39),(613,1625,33,50),(874,1640,40,50)]
settlement_mask=Image.new('L',(W,H)); draw=ImageDraw.Draw(settlement_mask)
for x,y,rx,ry in settlements:draw.ellipse((x-rx,y-ry,x+rx,y+ry),fill=255)
settlement=np.array(settlement_mask)>0
road_mask=Image.new('L',(W,H)); draw=ImageDraw.Draw(road_mask);bridge_mask=Image.new('L',(W,H));bd=ImageDraw.Draw(bridge_mask)
for t in roads['traces']:
 draw.line([tuple(p) for p in t['points']],fill=255,width=5)
 for i in t.get('bridges',[]):bd.line([tuple(t['points'][i]),tuple(t['points'][i+1])],fill=255,width=20)
road=np.array(road_mask)>0;bridge=np.array(bridge_mask)>0
knowledge={k:'briefing' for k in ['elevation','surface','vegetation','structures','water','road','passability','cover','concealment','movement','observation','communications']}
def world_point(i,col,row):return ((SPLIT+(19.5-row)/20*.46)*W,(i+(col+.5)/10)/9*H)
def rect(i,col,row):
 x0=int((SPLIT+(19-row)/20*.46)*W);x1=int((SPLIT+(20-row)/20*.46)*W)
 y0=int((i+col/10)/9*H);y1=int((i+(col+1)/10)/9*H)
 return x0,y0,x1,y1

def elevation(x,y,wet=0):
 value=101+21*((x/W-.54)/.46)+9*math.sin(y/H*math.pi*3)+4*math.sin(x/100)
 for f in features:
  dx=(x-f['center'][0])/f['radius'][0];dy=(y-f['center'][1])/f['radius'][1]
  value+=f['height']*math.exp(-1.5*(dx*dx+dy*dy))
 return round(value-20*wet)
def sample(mask,a,b,steps=70):
 xs=np.clip(np.linspace(a[0],b[0],steps).astype(int),0,W-1);ys=np.clip(np.linspace(a[1],b[1],steps).astype(int),0,H-1)
 return mask[ys,xs]
def roughness(x,y):
 return max([math.exp(-2*(((x-f['center'][0])/f['radius'][0])**2+((y-f['center'][1])/f['radius'][1])**2)) for f in features if f['kind'] in ['quarry','ridge','spoil']]+[0])
map_names=['Северный карьер','Озеро и лесной пояс','Водораздел','Шахтный промрайон','Речная дуга','Мост и пойма','Южный уступ','Озёрная гряда','Крайний южный рубеж']
maps=[];spawn=[];audit=[]
# Shared roads rasterize to legal cardinal cell transitions, including curved bank roads.
road_connections=[{} for _ in range(9)]
road_cells=[set() for _ in range(9)]
def road_grid(x,y):
 if not .54*W<=x<W or not 0<=y<H:return None
 sector=min(8,int(y/H*9));return sector,(min(9,int((y/H*9-sector)*10)),min(19,max(0,int(20-(x/W-.54)/.46*20))))
for t in roads['traces']:
 for segment in range(len(t['points'])-1):
  a,b=t['points'][segment:segment+2];steps=max(2,math.ceil(math.dist(a,b)*2));previous=None
  for x,y in zip(np.linspace(a[0],b[0],steps),np.linspace(a[1],b[1],steps)):
   current=road_grid(x,y)
   if current:
    sector,q=current;road_cells[sector].add(q)
    if previous and previous[0]==sector and previous[1]!=q:
     before=previous[1];sequence=[before,q]
     if before[0]!=q[0] and before[1]!=q[1]:
      options=[(before[0],q[1]),(q[0],before[1])]
      def road_amount(c):
       x0,y0,x1,y1=rect(sector,*c);return road[y0:y1,x0:x1].mean()
      middle=max(options,key=road_amount);sequence=[before,middle,q];road_cells[sector].add(middle)
     for aa,bb in zip(sequence,sequence[1:]):
      key=tuple(sorted([aa,bb]));road_connections[sector][key]=road_connections[sector].get(key,False) or segment in t.get('bridges',[])
   previous=current
for i in range(9):
 cells=[]
 for row in range(20):
  for col in range(10):
   x,y=world_point(i,col,row);x0,y0,x1,y1=rect(i,col,row)
   sl=np.s_[y0:y1,x0:x1];wet=float(water[sl].mean());woods=float(forest[sl].mean());rd=float(road[sl].mean());ind=float(industrial[sl].mean());built=float(settlement[sl].mean());br=bool(bridge[sl].any());rough=roughness(x,y)
   road_here=rd>.015; vegetation='forest' if woods>.38 else 'sparse' if woods>.18 else 'none';structure='industrial' if ind>.45 else 'ruins' if built>.38 else 'buildings' if built>.18 else 'none';water_kind='river' if wet>.1 and 765<y<1090 else 'pond' if wet>.1 else 'none'
   passable=wet<.38 or br or (col,row) in road_cells[i]
   surface='waterlogged' if wet>.1 else 'rough' if rough>.56 else 'firm';cover='strong' if structure in ['industrial','ruins'] else 'light' if vegetation!='none' or structure!='none' or rough>.65 else 'none'
   speed=(1.24 if road_here else .65 if surface=='rough' else .67 if surface=='waterlogged' else 1)*( .78 if vegetation=='forest' and not road_here else 1)*(.75 if structure!='none' and not road_here else 1)
   direct=.68 if cover=='strong' else .82 if cover=='light' else 1
   relief='water' if wet>.45 else 'floodplain' if wet>.1 else 'ridge' if rough>.45 else 'plain';near=[f for f in features if abs(x-f['center'][0])<f['radius'][0] and abs(y-f['center'][1])<f['radius'][1]]
   if near and relief not in ['water','floodplain']:relief={'quarry':'pit','spoil':'spoil-tip','ridge':'ridge','gully':'gully'}[max(near,key=lambda f:abs(f['height']))['kind']]
   labels=[]
   if water_kind!='none':labels.append('река' if water_kind=='river' else 'озеро')
   if road_here:labels.append('мост' if br else 'дорога')
   if vegetation=='forest':labels.append('лес')
   if structure!='none':labels.append('промзона' if structure=='industrial' else 'застройка')
   labels.extend(f['name'] for f in near)
   label=', '.join(labels) or 'Открытая местность'
   cells.append({'schemaVersion':2,'elevationM':elevation(x,y,wet),'layers':{'surface':surface,'vegetation':vegetation,'structures':structure,'road':'road' if road_here else 'none','water':water_kind,'passable':passable,'cover':cover,'concealment':'strong' if vegetation=='forest' else 'light' if cover!='none' else 'none','observation':'restricted' if vegetation=='forest' or structure!='none' else 'extended' if rough>.5 else 'normal','communications':'advantaged' if road_here else 'restricted' if vegetation=='forest' or rough>.65 else 'normal'},'knowledge':knowledge.copy(),'effects':{'movement':round(speed,3),'directDamage':direct,'artilleryDamage':.76 if structure!='none' else .9 if vegetation=='forest' else 1,'obstructionM':15 if structure=='industrial' else 9 if structure!='none' else 13 if vegetation=='forest' else 3 if vegetation=='sparse' else 0,'construction':1.35 if surface=='rough' else 1.5 if surface=='waterlogged' else 1},'composition':{k:round(v,3) for k,v in [('forest',woods),('buildings',max(ind,built)),('wet',wet),('rough',rough),('road',rd)]},'visual':{'col':col,'row':row,'label':label,'relief':relief,'features':labels,'confidence':'high' if labels else 'medium','note':'Координаты общего атласа; растительность и вода сверены с изображением, высоты моделируются по видимому рельефу.'},'label':label})
 edges=[];blocked=set()
 for row in range(20):
  for col in range(10):
   for dc,dr in [(1,0),(0,1)]:
    if col+dc>=10 or row+dr>=20:continue
    a,b=(col,row),(col+dc,row+dr);pa,pb=world_point(i,*a),world_point(i,*b);wetline=sample(water,pa,pb);wet_count=int(wetline.sum());bridgecross=bool((wetline&sample(bridge,pa,pb)).any())
    if wet_count>=7:
     key=tuple(sorted([a,b]));road_connection=key in road_connections[i]
     crossing='bridge' if bridgecross or road_connections[i].get(key,False) else 'crossing' if road_connection else None
     edges.append({'a':{'col':a[0],'row':a[1]},'b':{'col':b[0],'row':b[1]},'barrier':'river','crossing':crossing,'knowledge':'briefing'})
     if not crossing:blocked.add(tuple(sorted([a,b])))
 # Navigation components respect actual barriers; spawns come from a connected dry component.
 def neighbors(p):
  for dc,dr in [(1,0),(-1,0),(0,1),(0,-1)]:
   q=p[0]+dc,p[1]+dr
   if 0<=q[0]<10 and 0<=q[1]<20 and cells[q[1]*10+q[0]]['layers']['passable'] and tuple(sorted([p,q])) not in blocked:yield q
 components=[];unseen={(c,r) for r in range(20) for c in range(10) if cells[r*10+c]['layers']['passable']}
 while unseen:
  frontier=[next(iter(unseen))];component=set(frontier);unseen.difference_update(component)
  while frontier:
   for q in neighbors(frontier.pop()):
    if q in unseen:unseen.remove(q);component.add(q);frontier.append(q)
  components.append(component)
 major=max(components,key=len)
 side_spawns={}
 for side in ['blue','red']:
  p=roads['access'][i][side];ac=(p['y']*9-i)*10-.5;ar=19.5-(p['x']-.54)/.46*20
  choices=[]
  for center_col in range(1,9):
   for row in (range(15,19) if side=='blue' else range(1,6)):
    formation=[(center_col,row),(center_col-1,row+1 if side=='blue' else row-1),(center_col,row+1 if side=='blue' else row-1),(center_col+1,row+1 if side=='blue' else row-1)]
    if not all(q in major and cells[q[1]*10+q[0]]['composition']['wet']<.10 for q in formation):continue
    score=(center_col-ac)**2+(row-ar)**2+sum(cells[q[1]*10+q[0]]['composition']['rough'] for q in formation)*.1
    choices.append((score,formation))
  if not choices:raise RuntimeError(f'No dry spawn {i} {side}')
  formation=min(choices)[1];art_candidates=[(abs(c-formation[0][0])+.15*abs(r-(19 if side=='blue' else 0)),(c,r)) for c,r in major if r in ([18,19] if side=='blue' else [0,1]) and (c,r) not in formation and cells[r*10+c]['composition']['wet']<.1]
  if not art_candidates:raise RuntimeError(f'No dry artillery {i} {side}')
  art=min(art_candidates)[1];side_spawns[side]={'bases':[{'col':c,'row':r} for c,r in formation],'artillery':{'col':art[0],'row':art[1]},'roadAccess':p}
 maps.append({'id':f'brigade-{i}','revision':3,'name':map_names[i],'shortName':f'РО {i+1:02d}','description':'Участок единого шахтного ландшафта с общей дорожной сетью.','backgroundUrl':'','backgroundCrop':{'x':.54,'y':i/9,'width':.46,'height':1/9},'cols':10,'rows':20,'cells':cells,'edges':edges,'availability':'training'})
 spawn.append(side_spawns)
 audit.append({'district':i+1,'majorConnectedCells':len(major),'components':len(components),'waterCells':sum(not c['layers']['passable'] for c in cells),'roadCells':sum(c['layers']['road']=='road' for c in cells),'barriers':len(edges),'bridges':sum(e['crossing']=='bridge' for e in edges),'elevationRange':[min(c['elevationM'] for c in cells),max(c['elevationM'] for c in cells)],'spawns':side_spawns,'gateAccess':[]})
 for direction,boundary,col in [('north',i,0),('south',i+1,9)]:
  if not 1<=boundary<=8:continue
  for gate in roads['gates'][boundary-1]:
   q=(col,gate['row']);audit[-1]['gateAccess'].append({'direction':direction,'row':gate['row'],'road':gate['road'],'connected':q in major,'passable':cells[q[1]*10+q[0]]['layers']['passable']})
(ROOT/'terrain-world.json').write_text(json.dumps(maps,ensure_ascii=False,separators=(',',':')))
(ROOT/'world-spawns.json').write_text(json.dumps(spawn,ensure_ascii=False,indent=2))
(SOURCE/'world-terrain-features.json').write_text(json.dumps({'source':{'width':W,'height':H},'features':features,'waterRegions':water_regions,'industrialPolygons':industrial_polygons,'settlements':settlements},ensure_ascii=False,indent=2))
(ROOT/'world-terrain-audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2))
for a in audit:print({k:v for k,v in a.items() if k!='spawns'})
