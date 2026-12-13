import {commandTiming,networkQueueDepth} from './networkDiagnostics'

export interface OutboxEntry<T>{id:string;payload:T;createdAt:number;remoteId?:string;attempts:number;dedupeKey?:string}
interface Store {getItem(key:string):string|null;setItem(key:string,value:string):void}
/** Persist before sending; only one request may advance the send order. A lost
 * reply retains the same ID and payload. A transport ACK is not an apply ACK. */
export class OrderedOutbox<T>{
 private rows:OutboxEntry<T>[]=[]
 private running=false
 private closed=false
 private retryAt=0
 constructor(private key:string,private store:Store,private mode:string,private changed:(message:string,error?:boolean)=>void=()=>{}){
  const saved=JSON.parse(store.getItem(key)??'[]')
  if(!Array.isArray(saved)||saved.length>100||saved.some(r=>!r||typeof r.id!=='string'||!r.payload||!Number.isFinite(r.createdAt)||!Number.isSafeInteger(r.attempts)))throw Error('Не удалось прочитать очередь приказов. Сохранённые данные оставлены без изменений.')
  this.rows=saved;networkQueueDepth(this.rows.length)
 }
 get entries():ReadonlyArray<OutboxEntry<T>> {return this.rows}
 enqueue(id:string,payload:T,dedupeKey?:string):OutboxEntry<T>{
  const existing=dedupeKey?this.rows.find(r=>r.dedupeKey===dedupeKey):undefined
  if(existing)return existing
  if(this.rows.length>=100)throw Error('Очередь приказов заполнена. Дождитесь восстановления связи.')
  const row={id,payload:structuredClone(payload),createdAt:Date.now(),attempts:0,...(dedupeKey?{dedupeKey}:{})}
  this.persist([...this.rows,row]);commandTiming(id,this.mode,'queued');return row
 }
 acknowledge(test:(entry:OutboxEntry<T>)=>boolean,outcome:(entry:OutboxEntry<T>)=>{accepted?:boolean;reason?:string} =()=>({})):void{
  const completed=this.rows.filter(test);if(!completed.length)return
  this.persist(this.rows.filter(r=>!test(r)));this.retryAt=0
  // Routine command progress belongs in diagnostics, never battlefield popups.
  for(const row of completed){const result=outcome(row);commandTiming(row.id,this.mode,result.accepted===false?'rejected':result.accepted===true?'applied':'processed');if(result.accepted===false)this.changed(result.reason??'Приказ отклонён: обстановка изменилась.',true)}
 }
 private persist(rows:OutboxEntry<T>[]):void {this.store.setItem(this.key,JSON.stringify(rows));this.rows=rows;networkQueueDepth(rows.length)}
 async flush(send:(entry:OutboxEntry<T>)=>Promise<string>,allowed:()=>boolean=()=>true):Promise<void>{
  if(this.running||this.closed||Date.now()<this.retryAt||!allowed())return
  this.running=true
  try{
   for(;;){
    if(this.closed||!allowed())return
    const row=this.rows.find(r=>!r.remoteId);if(!row)return
    row.attempts++;this.persist([...this.rows]);commandTiming(row.id,this.mode,'sending')
    try{
     const remoteId=await send(row)
     if(this.closed)return
     if(this.rows.includes(row)){row.remoteId=remoteId;this.persist([...this.rows]);commandTiming(row.id,this.mode,'stored')}
     this.retryAt=0
    }catch(error){
     if(this.closed)return
     if(!this.rows.includes(row))continue
     const status=(error as {status?:number}).status
     const permissionDenied=String((error as {code?:string}).code??'').toLowerCase().replace(/[-_]/g,'').includes('permissiondenied')
     if(permissionDenied||[400,403,404,409,410,422].includes(status??0)){
      this.persist(this.rows.filter(r=>r!==row));commandTiming(row.id,this.mode,'rejected');this.changed(permissionDenied?'Сервер отклонил приказ: нет права на запись.':(error as Error).message||'Приказ отклонён сервером.',true)
      continue
     }
     this.retryAt=Date.now()+Math.min(30000,1000*2**Math.min(5,row.attempts-1))
     this.changed('Связь прервана. Приказ сохранён и будет отправлен повторно.',true);return
    }
   }
  }finally{this.running=false}
 }
 close():void{this.closed=true}
}
