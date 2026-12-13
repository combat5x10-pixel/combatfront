/** Per-response durations only: no queries, identities or command bodies leave
 * the server. DB duration sums awaited database calls, including a batch once. */
export async function measureNetworkRequest(env,run,clock=()=>performance.now()) {
 const started=clock(),rawStatements=new WeakMap();let databaseMs=0,queries=0,sqlMs=0,sqlSamples=0,executionMs=0,executionSamples=0;
 const readMetadata=result=>{
  for(const item of Array.isArray(result)?result:[result]){
   const meta=item?.meta,sql=meta?.timings?.sql_duration_ms,execution=meta?.duration;
   // Native SQL excludes network communication. Older bindings expose only
   // internal operation duration; keep it separate rather than relabelling it.
   if(typeof sql==='number'&&Number.isFinite(sql)&&sql>=0){sqlMs+=sql;sqlSamples++;}
   if(typeof execution==='number'&&Number.isFinite(execution)&&execution>=0){executionMs+=execution;executionSamples++;}
  }
 };
 const measured=async(action,metadata=false)=>{const at=clock();queries++;try{const result=await action();if(metadata)readMetadata(result);return result;}finally{databaseMs+=Math.max(0,clock()-at);}};
 const statement=raw=>{
  const wrapped=new Proxy(raw,{get(target,key){
   if(key==='bind')return (...args)=>statement(target.bind(...args));
   if(['first','all','run','raw'].includes(key))return (...args)=>measured(()=>target[key](...args),key==='all'||key==='run');
   const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
  }});rawStatements.set(wrapped,raw);return wrapped;
 };
 const db=env?.DB?new Proxy(env.DB,{get(target,key){
  if(key==='prepare')return (...args)=>statement(target.prepare(...args));
  if(key==='batch')return rows=>measured(()=>target.batch(rows.map(row=>rawStatements.get(row)??row)),true);
  const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
 }}):undefined;
 const response=await run(db?{...env,DB:db}:env);
 const timing=[`app;dur=${Math.max(0,clock()-started).toFixed(2)}`,`db;dur=${databaseMs.toFixed(2)}`,`db-queries;desc="${queries}"`];
 // Missing metadata is unknown, not zero. Coverage counts make partial native
 // timings explicit: first()/raw() do not return D1 execution metadata.
 if(sqlSamples)timing.push(`db-sql;dur=${sqlMs.toFixed(2)}`,`db-sql-samples;desc="${sqlSamples}"`);
 if(executionSamples)timing.push(`db-exec;dur=${executionMs.toFixed(2)}`,`db-exec-samples;desc="${executionSamples}"`);
 response.headers.set('server-timing',timing.join(', '));
 return response;
}
