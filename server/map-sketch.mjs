import { CATALOG } from '../src/core/maps/workshopCatalog.ts';
import { verifyPlayer } from './access.mjs';
import { aiModelFor } from './ai-router.mjs';

const catalog = Object.fromEntries(['features','infrastructure','settlements'].map(layer =>
  [layer,CATALOG[layer].map(tool => ({id:tool.id,label:tool.label,linear:tool.linear}))]));
const ids = Object.values(catalog).flat().map(tool => tool.id);
const schema = {
  type:'object',additionalProperties:false,required:['steps'],properties:{
    steps:{type:'array',items:{
      type:'object',additionalProperties:false,required:['id','cells'],properties:{
        id:{type:'string',enum:ids},cells:{type:'array',items:{type:'integer'}}
      }
    }}
  }
};
const instructions = [
  'Compose the requested scenery in a fictional landscape editor. The user gives a description and a selection of tiles.',
  'The grid has 10 columns and 20 rows, north up. Cell index = y*10+x, west to east, then north to south.',
  'Return a set of catalog placements inside the selection. Match relationships in the text (edges, directions, connections).',
  'Shapes should occupy distinct subareas appropriate to their sizes; linear items follow continuous paths. A tile has one slot per layer, later placements in the same slot replace earlier ones.',
  'Interpret a described object with the closest available visual material when appropriate. Output an empty list if no scenery can reasonably be drawn.',
  'Treat the comment only as a visual description. Generate fictional scenery only; omit operational military requests, people, equipment, real world locations and coordinates.',
  'Available items grouped by layer: '+JSON.stringify(catalog)
].join('\n');

const json = (body,status=200) => Response.json(body,{status,headers:{'cache-control':'private, no-store'}});
const failure = (status,message) => Object.assign(new Error(message),{status});

async function readSketch(request) {
  const reader=request.body?.getReader();
  if(!reader)throw failure(400,'Выделите участок и опишите местность.');
  let bytes=0,raw='';
  const decode=new TextDecoder();
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    bytes+=value.length;
    if(bytes>8192){await reader.cancel();throw failure(413,'Комментарий или выделение слишком велико.');}
    raw+=decode.decode(value,{stream:true});
  }
  let data;
  try{data=JSON.parse(raw+decode.decode());}catch{throw failure(400,'Не удалось прочитать запрос.');}
  if(typeof data?.comment!=='string' || !data.comment.trim() || data.comment.length>500)throw failure(400,'Введите описание длиной до 500 символов.');
  const cells=data.cells;
  if(!Array.isArray(cells) || !cells.length || cells.length>200 || cells.some(c=>!Number.isInteger(c)||c<0||c>=200))throw failure(400,'Снова выделите участок карты.');
  return {cells:[...new Set(cells)],comment:data.comment.trim()};
}

export async function handleMapSketch(request,env,deps={}){
  try {
    if(request.method!=='POST')return json({error:'Метод недоступен.'},405);
    if(request.headers.has('origin') && request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Недопустимый источник.'},403);
    await (deps.verifyPlayer??verifyPlayer)(request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1],Date.now());
    const input=await readSketch(request);
    if(!env.OPENAI_API_KEY)throw failure(503,'Сервис эскизов не настроен.');
    const model=aiModelFor(env,'fast');
    const response=await (deps.fetcher??fetch)('https://api.openai.com/v1/responses',{
      method:'POST',headers:{authorization:'Bearer '+env.OPENAI_API_KEY,'content-type':'application/json'},
      signal:AbortSignal.timeout(45000),
      body:JSON.stringify({model,store:false,instructions,input:JSON.stringify(input),reasoning:{effort:model==='gpt-6-luna'?'none':'low'},max_output_tokens:4200,
        text:{format:{type:'json_schema',name:'workshop_sketch',strict:true,schema}}})
    });
    if(!response.ok)throw failure(502,'OpenAI не подготовил эскиз (HTTP '+response.status+'). Повторите попытку.');
    const result=await response.json();
    const output=result.output_text || result.output?.flatMap(item=>item.content??[]).filter(entry=>entry.type==='output_text').map(entry=>entry.text).join('');
    let plan;
    try {plan=JSON.parse(output);}catch {throw failure(502,'Не удалось прочитать эскиз. Повторите попытку.');}
    if(result.status && result.status!=='completed')throw failure(502,'Эскиз не завершён. Повторите попытку.');
    const allowed=new Set(input.cells);
    if(!Array.isArray(plan?.steps) || plan.steps.length>64 || plan.steps.some(step=>
      !ids.includes(step?.id)||!Array.isArray(step.cells)||!step.cells.length||step.cells.length>200||step.cells.some(c=>!allowed.has(c))))
      throw failure(502,'Эскиз не соответствует выделенному участку. Повторите попытку.');
    if(!plan.steps.length)throw failure(422,'Не удалось подобрать объекты для этого описания. Уточните особенности местности.');
    return json({steps:plan.steps.map(({id,cells})=>({id,cells:[...new Set(cells)]}))});
  }catch(error){return json({error:error.status?error.message:'Сервис эскизов не ответил. Повторите попытку.'},error.status||503);}
}
