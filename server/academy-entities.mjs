import {tacticalContentHash as hash} from '../src/game/tactics/fingerprint';
import {academyIntegrityHash} from './academy-integrity';
import {readArchivedAcademyChunk} from './academy-storage-recovery.mjs';

// Independent, immutable entity revisions in the existing account-owned archive.
// The small account row is only their atomic manifest; no DDL is needed to read
// or migrate an old account. Chunk rows stay below D1's per-row limit.
const CHUNK_CHARS=32768;
const MAX_ENTITY_BYTES=8*1024*1024;
const MAX_CHUNKS=Math.ceil(MAX_ENTITY_BYTES/CHUNK_CHARS);
const tooLarge=()=>{throw Object.assign(new Error('Объём активных данных превышает безопасный предел восстановления. Последняя подтверждённая запись сохранена; требуется архивирование завершённых материалов.'),{status:413,code:'ACADEMY_ENTITY_LIMIT'});};
const withinBudget=refs=>refs.length<=1000&&refs.reduce((sum,ref)=>sum+ref.byteLength,0)<=MAX_ENTITY_BYTES;
const bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;
const fail=()=>{throw Object.assign(new Error('Не удалось проверить целостность сохранения Академии. Последняя подтверждённая запись не изменена.'),{status:503,code:'ACADEMY_ENTITY_INTEGRITY'});};
const atPath=(object,path)=>path.reduce((value,key)=>value?.[key],object);
const parentAt=(object,path)=>atPath(object,path.slice(0,-1));
// Most entities are unchanged between saves, and a warm isolate saves the
// same account repeatedly (championship player-step every few seconds). The
// JS SHA-256 of every entity cost ~40 ms per save; identical text has the
// identical digest, so it is remembered. Bounded by characters held.
const DIGEST_CACHE_CHARS=16*1024*1024;
const digests=new Map();let digestChars=0;
export function contentDigest(text){
 const known=digests.get(text);if(known!==undefined)return known;
 const digest=hash(text);
 if(text.length>=1024&&text.length<=DIGEST_CACHE_CHARS){
  if(digestChars+text.length>DIGEST_CACHE_CHARS){digests.clear();digestChars=0;}
  digests.set(text,digest);digestChars+=text.length;
 }
 return digest;
}
function entity(kind,entityId,value,previous,now){
 const text=JSON.stringify(value),byteLength=new TextEncoder().encode(text).length;if(byteLength>MAX_ENTITY_BYTES)tooLarge();
 const digest=contentDigest(text);
 if(previous?.kind===kind&&previous?.entityId===entityId&&previous?.hash===digest)return {ref:{...previous},entries:[]};
 const revision=(previous?.revision??0)+1,id=`${entityId}:${digest}`,entries=[];
 for(let i=0;i<text.length;i+=CHUNK_CHARS)entries.push({kind,id:`${id}:${entries.length}`,at:now,payload:{text:text.slice(i,i+CHUNK_CHARS)}});
 return {ref:{kind,entityId,id,revision,hash:digest,chunks:entries.length,byteLength},entries};
}
const validRef=ref=>ref&&typeof ref.kind==='string'&&typeof ref.entityId==='string'&&typeof ref.id==='string'&&typeof ref.hash==='string'&&/^[a-f0-9]{64}$/.test(ref.hash)&&Number.isSafeInteger(ref.chunks)&&ref.chunks>0&&ref.chunks<=MAX_CHUNKS&&Number.isSafeInteger(ref.byteLength)&&ref.byteLength>0&&ref.byteLength<=MAX_ENTITY_BYTES&&Number.isSafeInteger(ref.revision)&&ref.revision>0;
const signature=storage=>hash({schema:storage.schema,entities:storage.entities,backup:storage.backup});

/** Each active checkpoint is split from the profile on every save. Oversized
 * collections also split, keeping arbitrary history growth off the row limit.
 * Every replaced byte already has a guarded archive entry in the same batch. */
export function prepareAcademyEntities(input,previousStored,now){
 const state=structuredClone(input);delete state._academyStorage;
 const previous=previousStored?._academyStorage,refs=[],entries=[];
 const previousRefs=new Map((previous?.entities??[]).map(ref=>[ref.entityId,ref]));
 const extract=(path,kind,entityId)=>{
  const value=atPath(state,path);if(value===undefined)return;
  const result=entity(kind,entityId,value,previousRefs.get(entityId),now);
  refs.push({...result.ref,path});entries.push(...result.entries);delete parentAt(state,path)[path.at(-1)];
 };
 // Split checkpoints before the account has approached its byte limit.
 for(const field of ['jobs','benchmarks','tournaments','playerGames','externalEvaluations'])for(let i=0;i<(state[field]?.length??0);i++){
  const item=state[field][i],key=field==='playerGames'?'runtime':'checkpoint';
  if(item?.[key]!==undefined)extract([field,i,key],field==='jobs'?'academy-task-data':'active-match-data',`${field}:${item.id}:${key}`);
 }
 // Field collections are independently addressed as well; keep ordinary small
 // dossiers inline for old clients and settings-only database readers.
 const protectedFields=new Set(['version','_academyStorage','institutionPolicies','preferences','computeBudget','workStatus']);
 const extractField=key=>{
  // Fold earlier child references back into this collection before extracting;
  // nested references never depend on the iteration/read order.
  for(let i=refs.length-1;i>=0;i--)if(refs[i].path[0]===key){const ref=refs.splice(i,1)[0];parentAt(state,ref.path)[ref.path.at(-1)]=atPath(input,ref.path);for(let j=entries.length-1;j>=0;j--)if(entries[j].kind===ref.kind&&entries[j].id.startsWith(ref.id+':'))entries.splice(j,1);}
  extract([key],key==='lessons'||key==='jobs'?'academy-task-data':key==='tournaments'||key==='playerGames'||key==='careerEvents'?'match-result-data':'player-profile-data',`field:${key}`);
 };
 for(const key of Object.keys(state))if(!protectedFields.has(key)&&bytes(state[key])>128*1024)extractField(key);
 // Many individually small collections must not add up to another giant row.
 for(const key of Object.keys(state).filter(key=>!protectedFields.has(key)).sort((a,b)=>bytes(state[b])-bytes(state[a]))){
  if(bytes(state)<=256*1024)break;extractField(key);
 }
 if(!refs.length&&!previous?.backup)return {state,entries,split:false};
 let backup=previous?.backup;
 if(!backup){
  // Exact pre-migration committed payload, never a reconstruction from summaries.
  const original=previousStored??input,result=entity('storage-backup',`legacy:${previousStored?.version??0}`,original,null,now);
  backup=result.ref;entries.push(...result.entries);
 }
 if(!withinBudget(refs))tooLarge();
 const storage={schema:2,entities:refs,backup};state._academyStorage={...storage,hash:signature(storage)};
 return {state,entries,split:true};
}

async function readEntities(db,uid,refs){
 if(!refs.every(validRef)||!withinBudget(refs))fail();
 const wanted=refs.flatMap(ref=>Array.from({length:ref.chunks},(_,i)=>({kind:ref.kind,id:`${ref.id}:${i}`}))),found=new Map();
 for(let offset=0;offset<wanted.length;offset+=80){
  const page=wanted.slice(offset,offset+80);
  const rows=(await db.prepare('SELECT kind,id,payload FROM academy_history WHERE uid=? AND kind IN (SELECT value FROM json_each(?)) AND id IN (SELECT value FROM json_each(?))').bind(uid,JSON.stringify([...new Set(page.map(item=>item.kind))]),JSON.stringify(page.map(item=>item.id))).all()).results??[];
  for(const row of rows)found.set(`${row.kind}:${row.id}`,row.payload);
  // Normally current manifests remain hot. This also keeps an older immutable
  // manifest readable after verified obsolete revisions moved to object storage.
  const missing=page.filter(item=>!found.has(`${item.kind}:${item.id}`));
  for(let start=0;start<missing.length;start+=8)await Promise.all(missing.slice(start,start+8).map(async item=>{
   const key=`${item.kind}:${item.id}`;
   const payload=await readArchivedAcademyChunk(db,uid,item.kind,item.id);if(payload!==null)found.set(key,payload);
  }));
 }
 return Promise.all(refs.map(async ref=>{
  let text='';
  for(let i=0;i<ref.chunks;i++){
   const payload=found.get(`${ref.kind}:${ref.id}:${i}`);if(typeof payload!=='string')fail();
   let chunk;try{chunk=JSON.parse(payload).text;}catch{fail();}
   if(typeof chunk!=='string'||chunk.length>CHUNK_CHARS)fail();text+=chunk;if(text.length>MAX_ENTITY_BYTES)fail();
  }
  if(new TextEncoder().encode(text).length!==ref.byteLength||await academyIntegrityHash(text)!==ref.hash)fail();
  try{return JSON.parse(text);}catch{fail();}
 }));
}
export async function hydrateAcademyEntities(db,uid,input){
 const storage=input?._academyStorage;if(!storage)return input;
 if(storage.schema!==2||!Array.isArray(storage.entities)||signature(storage)!==storage.hash)fail();
 const values=await readEntities(db,uid,storage.entities),state=structuredClone(input);
 storage.entities.forEach((ref,index)=>{
  if(!Array.isArray(ref.path)||!ref.path.length||ref.path.some(key=>typeof key!=='string'&&typeof key!=='number')||ref.path.some(key=>['__proto__','constructor','prototype'].includes(key)))fail();
  const parent=parentAt(state,ref.path);if(!parent||atPath(state,ref.path)!==undefined)fail();
  parent[ref.path.at(-1)]=values[index];
 });
 delete state._academyStorage;return state;
}
/** Read-only projection: a battle needs current policies, never active training
 * checkpoints or completed match evidence. Only selected entity roots are read;
 * their exact bytes and the complete manifest signature remain verified. */
export async function readAcademyEntityFields(db,uid,input,fields,{nested=true}={}){
 const selected=new Set(fields),state=Object.fromEntries(Object.entries(input).filter(([key])=>selected.has(key)));
 const storage=input?._academyStorage;
 if(!storage)return state;
 if(storage.schema!==2||!Array.isArray(storage.entities)||signature(storage)!==storage.hash||!storage.entities.every(validRef)||!withinBudget(storage.entities))fail();
 for(const ref of storage.entities)if(!Array.isArray(ref.path)||!ref.path.length||ref.path.some(key=>typeof key!=='string'&&typeof key!=='number')||ref.path.some(key=>['__proto__','constructor','prototype'].includes(key)))fail();
 // Summary-only consumers can skip separate checkpoint bodies while still
 // checking the entire manifest. Root collections retain their signed content.
 const refs=storage.entities.filter(ref=>selected.has(ref.path[0])&&(nested||ref.path.length===1)),values=await readEntities(db,uid,refs);
 refs.forEach((ref,index)=>{
  const parent=parentAt(state,ref.path);if(!parent||atPath(state,ref.path)!==undefined)fail();
  parent[ref.path.at(-1)]=values[index];
 });
 return state;
}
/** Read-only recovery inspection; account identity remains part of every lookup. */
export async function readAcademyMigrationBackup(db,uid,stored){
 const storage=stored?._academyStorage;if(!storage)return null;
 if(storage.schema!==2||signature(storage)!==storage.hash)fail();
 return (await readEntities(db,uid,[storage.backup]))[0];
}
