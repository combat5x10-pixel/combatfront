import {parentPort,workerData} from 'node:worker_threads'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
if(workerData.database!==':memory:'&&existsSync(workerData.database))throw Error('Capacity tests require a new disposable SQLite path')
const db=new DatabaseSync(workerData.database)
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;')
for(const file of readdirSync(workerData.migrations).filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync(join(workerData.migrations,file),'utf8'))
const execute=op=>{const s=db.prepare(op.sql),args=op.values??[];if(op.method==='first')return s.get(...args)??null;if(op.method==='all')return {results:s.all(...args)};if(s.columns().length){const results=s.all(...args);return {results,meta:{changes:/^\s*(SELECT|PRAGMA|EXPLAIN)\b/i.test(op.sql)?0:Number(db.prepare('SELECT changes() AS n').get().n)}}}return {results:[],meta:{changes:Number(s.run(...args).changes)}}}
parentPort.postMessage({ready:true})
parentPort.on('message',message=>{
 const at=performance.now();try{
  let value
  if(message.batch){db.exec('BEGIN');try{value=message.batch.map(execute);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}}
  else value=execute(message)
  parentPort.postMessage({id:message.id,value,sqlMs:performance.now()-at,sqlOperations:message.batch?.length??1})
 }catch(error){parentPort.postMessage({id:message.id,error:error.message})}
})
