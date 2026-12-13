import {withVerificationMap} from '../src/core/maps/catalog'
import {toMapDefinition} from '../src/core/maps/mapWorkshop'
import {isWorkshopRoomRecipe} from '../src/core/maps/workshopRecipeSchema'
import {isWorkshopMapId,type WorkshopMapId} from '../src/core/maps/types'

function fail(status:number,message:string):never {throw Object.assign(new Error(message),{status})}
const sha256 = /^[a-f0-9]{64}$/

export async function readTacticMap(db:any,uid:string,mapId:WorkshopMapId){
  const row=await db.prepare('SELECT name,recipe FROM tactical_map_publications WHERE uid=? AND map_id=?').bind(uid,mapId).first()
  if(!row)fail(409,'Откройте эту опубликованную редакцию карты в конструкторе и выберите её в Академии.')
  return row
}

// IDs match publishForPractice. The first recipe pinned by this account is immutable.
export async function pinTacticMap(db:any,uid:string,mapId:WorkshopMapId,input:any){
  if(!input){await readTacticMap(db,uid,mapId);return}
  if(typeof input.name!=='string'||!input.name.trim()||input.name.length>150||typeof input.sourceId!=='string'||!input.sourceId||input.sourceId.length>200||
    !Number.isSafeInteger(input.revision)||input.revision<1||!sha256.test(input.artKey)||!sha256.test(input.imageHash)||
    !isWorkshopRoomRecipe(input.recipe)||input.recipe.projectArtEdits!==undefined)fail(400,'Некорректная редакция карты.')
  const identity=JSON.stringify([input.sourceId,input.revision,input.artKey,input.imageHash])
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity))
  if(mapId!=='workshop-map-'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''))fail(400,'Идентификатор редакции карты не совпадает.')
  const recipe=JSON.stringify(input.recipe)
  if(new TextEncoder().encode(recipe).byteLength>500000)fail(413,'Карта слишком велика для проверки.')
  await db.prepare('INSERT OR IGNORE INTO tactical_map_publications(uid,map_id,name,recipe) VALUES(?,?,?,?)').bind(uid,mapId,input.name.trim(),recipe).run()
  if((await readTacticMap(db,uid,mapId)).recipe!==recipe)fail(409,'Под этим номером уже сохранена другая редакция карты.')
}

export async function onTacticMap<T>(db:any,uid:string,mapId:string,step:()=>T):Promise<T>{
  if(!isWorkshopMapId(mapId))return step()
  const row=await readTacticMap(db,uid,mapId)
  return withVerificationMap(toMapDefinition(JSON.parse(row.recipe),mapId,row.name),step)
}
