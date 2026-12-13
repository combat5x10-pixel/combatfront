import test from 'node:test'
import assert from 'node:assert/strict'
import {auth} from '../src/firebase/config'
import {emptyBriefing} from '../src/game/brigade/briefing'
import {defaultEnemyProfile} from '../src/core/enemy-ai'
import {emptyAcademy,operationalAcademy,ACADEMY_RULES} from '../src/game/academy/domain'
import {battleBriefing,loadBriefing,saveBriefing} from '../src/game/brigade/briefing-store'
import {battleEnemyProfile,loadEnemyProfile,saveEnemyProfile} from '../src/game/enemy/store'

function fixture(){
 const previousUser=auth.currentUser,previousFetch=globalThis.fetch,descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
 const values=new Map<string,string>(),storage={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,String(value))}
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage})
 const owner=(uid:string|null)=>{(auth as any).currentUser=uid?{uid,getIdToken:async()=>`test-${uid}`}:null}
 owner('first-owner')
 return {values,owner,restore(){(auth as any).currentUser=previousUser;globalThis.fetch=previousFetch;if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else Reflect.deleteProperty(globalThis,'localStorage')}}
}
const academy=()=>({operational:operationalAcademy(emptyAcademy()),rulesVersion:ACADEMY_RULES})
const cases=[
 {name:'friendly',key:'brigade-confirmed-briefing',path:'briefing',profile:emptyBriefing,read:()=>loadBriefing({backgroundSync:false}),battle:battleBriefing,save:()=>saveBriefing(emptyBriefing(),1)},
 {name:'enemy',key:'combat-enemy-profile',path:'enemy',profile:defaultEnemyProfile,read:()=>loadEnemyProfile({backgroundSync:false}),battle:battleEnemyProfile,save:()=>saveEnemyProfile(defaultEnemyProfile(),1)},
]

test('a delayed profile read cannot populate another account cache after switch or sign-out',async()=>{
 for(const entry of cases)for(const next of ['second-owner',null]){
  const f=fixture();let release!:(response:Response)=>void,entered!:()=>void
  const started=new Promise<void>(resolve=>{entered=resolve})
  f.values.set(`${entry.key}:first-owner`,'existing-first');f.values.set(`${entry.key}:second-owner`,'existing-second')
  try{
   globalThis.fetch=async path=>{assert.equal(String(path),`/api/brigade/${entry.path}`);entered();return new Promise(resolve=>{release=resolve})}
   const pending=entry.read();await started;f.owner(next);release(Response.json({profile:entry.profile(),version:2,available:true}))
   await assert.rejects(pending,(error:any)=>error.status===401,entry.name)
   assert.equal(f.values.get(`${entry.key}:first-owner`),'existing-first')
   assert.equal(f.values.get(`${entry.key}:second-owner`),'existing-second')
   assert.equal(f.values.has(`${entry.key}:local`),false)
  }finally{f.restore()}
 }
})

test('a profile save finishing after account switch neither confirms nor poisons the new account cache',async()=>{
 for(const entry of cases){
  const f=fixture();let release!:(response:Response)=>void,entered!:()=>void
  const started=new Promise<void>(resolve=>{entered=resolve})
  try{
   f.values.set(`${entry.key}:second-owner`,'untouched')
   globalThis.fetch=async()=>{entered();return new Promise(resolve=>{release=resolve})}
   const pending=entry.save();await started;f.owner('second-owner');release(Response.json({version:2}))
   await assert.rejects(pending,(error:any)=>error.status===401,entry.name)
   assert.equal(f.values.get(`${entry.key}:second-owner`),'untouched')
   assert.equal(f.values.has(`${entry.key}:first-owner`),false)
  }finally{f.restore()}
 }
})

test('battle preparation never falls back to the new account profile after a delayed response',async()=>{
 for(const entry of cases){
  const f=fixture();let release!:(response:Response)=>void,entered!:()=>void
  const started=new Promise<void>(resolve=>{entered=resolve})
  try{
   const second=JSON.stringify(entry.profile());f.values.set(`${entry.key}:second-owner`,second)
   globalThis.fetch=async path=>{
    if(String(path).includes('academy?operational=1'))return Response.json(academy())
    entered();return new Promise(resolve=>{release=resolve})
   }
   const pending=entry.battle();await started;f.owner('second-owner');release(Response.json({profile:entry.profile(),version:2,available:true}))
   await assert.rejects(pending,(error:any)=>error.status===401,entry.name)
   assert.equal(f.values.get(`${entry.key}:second-owner`),second)
   assert.equal(f.values.has(`${entry.key}:first-owner`),false)
  }finally{f.restore()}
 }
})

test('brigade preparation requests both profiles and one shared Academy projection concurrently without history scans',{timeout:5000},async()=>{
 const f=fixture(),paths:string[]=[];let release!:()=>void,entered!:()=>void
 const gate=new Promise<void>(resolve=>{release=resolve}),started=new Promise<void>(resolve=>{entered=resolve})
 try{
  globalThis.fetch=async path=>{
   const url=String(path);paths.push(url);if(paths.length===3)entered();await gate
   if(url.endsWith('academy?operational=1'))return Response.json(academy())
   if(url.endsWith('/enemy'))return Response.json({profile:defaultEnemyProfile(),version:2,available:true})
   if(url.endsWith('/briefing'))return Response.json({profile:emptyBriefing(),version:3})
   throw new Error(`Unexpected background read: ${url}`)
  }
  const enemy=battleEnemyProfile(),friendly=battleBriefing()
  await started
  assert.deepEqual(paths.slice().sort(),['/api/brigade/academy?operational=1','/api/brigade/briefing','/api/brigade/enemy'])
  release();const results=await Promise.all([enemy,friendly])
  assert.ok(results.every(result=>result.academy?.rulesVersion===ACADEMY_RULES))
  assert.equal(paths.length,3)
 }finally{release();f.restore()}
})
