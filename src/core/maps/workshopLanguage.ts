/** Input aliases only: saved map IDs and canonical catalogue labels never change. */
export const workshopLanguageTerms:Record<string,string[]>={
 road:['road','дорога'],highway:['highway','motorway','шосе','автомагістрал'],
 'dirt-road':['dirt road','country road','ґрунтов* дорог','грунтов* дорог','путівець'],
 footpath:['path','footpath','trail','стежк'],railway:['railway','railroad','залізниц','залізнич* колі'],
 bridge:['bridge','міст','мост'],crossing:['crossing','переправ'],ford:['ford','брід','броду'],
 tunnel:['tunnel','тунель'],viaduct:['viaduct','віадук','шляхопровід'],station:['station','railway station','станці'],
 depot:['depot'],plant:['factory','plant'],warehouse:['warehouse','hangar'],mine:['mine'],sawmill:['sawmill','лісопил'],
 powerplant:['power station','power plant','електростанц'],silo:['grain silo','silo','елеватор'],farm:['farm'],
 port:['port','harbour','harbor'],dam:['dam','гребл'],airfield:['airfield','airport','аеродром','аеропорт'],ruin:['ruin','руїн'],
 farmstead:['farmstead','хутір'],hamlet:['hamlet','small settlement','селищ'],village:['village','село'],
 township:['township','urban settlement','селищ* міськ* тип'],town:['small town','town','мале міст'],
 city:['city','місто','міста'], 'large-city':['large city','велике міст'],metro:['metropolis','мегаполіс'],
 hill:['hill','височин','пагорб'],ridge:['ridge','гребін'],gully:['gully','ravine','яр'],basin:['basin','lowland','низин'],
 cliff:['cliff','урвищ','скел'],pit:['pit','яма'],embankment:['embankment','насип'],spoil:['spoil heap','терикон'],
 quarry:['quarry','кар’єр','кар\'єр'],boulder:['boulder','scree','кам’янист','кам\'янист'],lake:['lake'],pond:['pond','ставок','ставк'],
 river:['river','річк','рік'],stream:['stream','струмок','струмк'],marsh:['marsh','swamp','болото'],
 'flood-meadow':['flood meadow','заплавн* лук','заплав'],sandbank:['sandbank','sandbar','піщан* мілин','мілин'],
 wood:['wood','forest','ліс'],grove:['grove','гай','гаю','лісосмуг'],scrub:['scrub','bush','чагарник','кущ'],
 crop:['field','cropland','поле'],orchard:['orchard','fruit garden','фруктов* сад'],meadow:['meadow','grassland','лука','луки','галявин'],
}
export const workshopWords=(value:string):string[]=>value.toLowerCase().replace(/ё/g,'е').match(/[\p{L}]+/gu)??[]
