import {verifyPlayer} from './access.mjs'
import {MAX_WORKSHOP_PROJECT_BYTES,validateWorkshopProject,type WorkshopProjectPackage} from '../shared/workshop-project'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const fail=(status:number,message:string):never=>{throw Object.assign(new Error(message),{status})}
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'cache-control':'private, no-store'}})
const summaryColumns='id,revision,name,updated_at AS updatedAt,sha256'
async function readUpload(request:Request){
  // The envelope adds only identifiers and the expected revision.
  const limit=MAX_WORKSHOP_PROJECT_BYTES+1024
  if(Number(request.headers.get('content-length'))>limit)fail(413,'Проект слишком большой.')
  const reader=request.body?.getReader()
  if(!reader)throw Object.assign(new Error('Проект не передан.'),{status:400})
  const chunks:Uint8Array<ArrayBuffer>[]=[]
  let total=0
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      total+=value.byteLength
      if(total>limit){await reader.cancel();fail(413,'Проект слишком большой.')}
      chunks.push(value as Uint8Array<ArrayBuffer>)
    }
  }finally{reader.releaseLock()}
  try{return JSON.parse(await new Blob(chunks).text())}catch{fail(400,'Не удалось прочитать файл проекта.')}
}
export async function handleWorkshopProjects(request:Request,env:any,dependencies:{identify?:(token:string,now:number)=>Promise<{uid:string}>,now?:()=>number}={}){
  try{
    const url=new URL(request.url),prefix='/api/workshop-projects'
    if(url.pathname!==prefix&&!url.pathname.startsWith(prefix+'/'))return json({error:'Проект не найден.'},404)
    const id=url.pathname.slice(prefix.length+1),origin=request.headers.get('origin')
    if(origin&&origin!==url.origin)fail(403,'Недопустимый источник запроса.')
    if(id&&!uuid.test(id))fail(404,'Проект не найден.')
    const token=request.headers.get('authorization')?.match(/^Bearer (\S{1,12000})$/)?.[1]
    if(!token)return json({error:'Войдите в игру.'},401)
    const now=(dependencies.now??Date.now)(),{uid}=await (dependencies.identify??verifyPlayer)(token,now)
    const db=env.DB,bucket=env.REPLAYS
    if(!db||!bucket)fail(503,'Хранилище проектов временно недоступно.')
    if(!id&&request.method==='GET'){
      const after=url.searchParams.get('after')??''
      if(after&&!uuid.test(after))fail(400,'Некорректная страница каталога.')
      const rows=(await db.prepare(`SELECT ${summaryColumns} FROM workshop_project_revisions p WHERE p.uid=? AND p.id>? AND NOT EXISTS(SELECT 1 FROM workshop_project_revisions n WHERE n.uid=p.uid AND n.id=p.id AND n.revision>p.revision) ORDER BY p.id LIMIT 101`).bind(uid,after).all()).results
      return json({projects:rows.slice(0,100),next:rows.length>100?rows[99].id:null})
    }
    const latest=()=>db.prepare(`SELECT ${summaryColumns},object_key FROM workshop_project_revisions WHERE uid=? AND id=? ORDER BY revision DESC LIMIT 1`).bind(uid,id).first()
    if(id&&request.method==='GET'){
      const row=await latest()
      if(!row)return json({error:'Проект не найден.'},404)
      const object=await bucket.get(row.object_key)
      if(!object)fail(503,'Не удалось прочитать сохранённую редакцию. Повторите загрузку.')
      return json({id,revision:row.revision,project:await object.json()})
    }
    if(!id||request.method!=='POST')return json({error:'Метод не поддерживается.'},405)
    const body=await readUpload(request)
    if(!body||!uuid.test(body.requestId)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<0)fail(400,'Проверьте номер редакции и идентификатор сохранения.')
    let project:WorkshopProjectPackage
    try{project=await validateWorkshopProject(body.project)}catch(e){return json({error:e instanceof Error?e.message:'Проект повреждён.'},400)}
    const receipt=async()=>{
      const row=await db.prepare(`SELECT ${summaryColumns} FROM workshop_project_revisions WHERE uid=? AND id=? AND request_id=?`).bind(uid,id,body.requestId).first()
      if(row&&(row.revision!==body.expectedRevision+1||row.sha256!==project.sha256))fail(409,'Этот запрос уже использован для другой редакции.')
      return row
    }
    const previous=await receipt()
    if(previous)return json(previous)
    if(((await latest())?.revision??0)!==body.expectedRevision)fail(409,'Проект уже изменился на другом устройстве. Загрузите последнюю редакцию.')
    const objectKey='workshop-project/v1/'+encodeURIComponent(uid)+'/'+id+'/'+crypto.randomUUID()
    await bucket.put(objectKey,JSON.stringify(project),{httpMetadata:{contentType:'application/json'}})
    const revision=body.expectedRevision+1
    const saved=await db.prepare('INSERT OR IGNORE INTO workshop_project_revisions(uid,id,revision,request_id,name,updated_at,sha256,object_key) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COALESCE(MAX(revision),0) FROM workshop_project_revisions WHERE uid=? AND id=?)=?')
      .bind(uid,id,revision,body.requestId,project.name,now,project.sha256,objectKey,uid,id,body.expectedRevision).run()
    if(saved.meta.changes===1)return json({id,revision,name:project.name,updatedAt:now,sha256:project.sha256})
    // Unique per attempt. A race loser cannot remove a successful writer's object.
    await bucket.delete(objectKey)
    const raced=await receipt()
    return raced?json(raced):json({error:'Проект уже изменился на другом устройстве. Загрузите последнюю редакцию.'},409)
  }catch(e){const error=e as Error&{status?:number};return json({error:error.status?error.message:'Не удалось открыть хранилище проектов.'},error.status??503)}
}
