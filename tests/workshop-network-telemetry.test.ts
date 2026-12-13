import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createRequire as createTestRequire} from 'node:module'
import {resolve} from 'node:path'
import {runInNewContext} from 'node:vm'
import {readApiJson} from '../src/game/apiRequest'

const ts=createTestRequire(import.meta.url)(resolve('node_modules/typescript/lib/typescript.js'))
const code=ts.transpileModule(readFileSync('src/game/workshopRoomClient.ts','utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText

test('workshop failures count once across invalid JSON, HTTP rejection and transport failure, and requests always finish',async()=>{
 let failures=0,active=0,responses=0
 let fetcher:()=>Promise<Response>=async()=>Response.json({ok:true})
 const modules:Record<string,unknown>={
  './admission':{admissionHeaders:()=>({'x-combat-session':'session'})},
  './networkDiagnostics':{networkFailure:()=>failures++,networkUpload:()=>{},networkResponse:()=>responses++,networkRequestStarted:()=>{active++;return ()=>active--}},
  '../firebase/config':{auth:{currentUser:{uid:'player',getIdToken:async()=>'token'}}},
  '../core/maps/catalog':{},'../core/maps/types':{},'../core/match':{},
  './apiRequest':{readApiJson,fetchApiResponse:()=>fetcher()},
 }
 const exports:Record<string,any>={}
 runInNewContext(code,{exports,require:(id:string)=>{assert.ok(id in modules,`Unexpected import: ${id}`);return modules[id]},performance,TextEncoder,AbortSignal})
 for(const sample of [
  {label:'malformed success',response:()=>Promise.resolve(new Response('{',{status:200})),error:/неполный ответ/},
  {label:'malformed rejection',response:()=>Promise.resolve(new Response('{',{status:503})),error:/неполный ответ/},
  {label:'JSON rejection',response:()=>Promise.resolve(Response.json({error:'Занято'},{status:429})),error:/Занято/},
  {label:'transport rejection',response:()=>Promise.reject(Error('offline')),error:/offline/},
 ]){
  const before=failures;fetcher=sample.response
  await assert.rejects(exports.workshopRoomCall('room/checkpoint'),sample.error,sample.label)
  assert.equal(failures-before,1,sample.label)
  assert.equal(active,0,sample.label)
 }
 fetcher=async()=>Response.json({ok:true})
 assert.deepEqual(await exports.workshopRoomCall('room/checkpoint'),{ok:true})
 assert.equal(failures,4);assert.equal(responses,1);assert.equal(active,0)
})
