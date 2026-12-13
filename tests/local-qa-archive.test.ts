import test from 'node:test'
import assert from 'node:assert/strict'
import {auth} from '../src/firebase/config'
import {getReplayWithSource,saveReplay} from '../src/firebase/replays'
import {recordTraining,getTrainingRecords} from '../src/firebase/training'
import type {BattleRecord,ReplayRecording} from '../src/types'
const tape:ReplayRecording={revision:2,authoritative:true,mapId:'flat-v1',tickMs:50,durationSeconds:1,blueNickname:'QA',redNickname:'AI',frames:[{tick:0,seconds:0,forces:[],artillery:[]},{tick:20,seconds:1,forces:[],artillery:[]}],events:[]}
function browser(hostname:string){const previous={window:globalThis.window,localStorage:globalThis.localStorage,user:auth.currentUser};const values=new Map<string,string>();Object.assign(globalThis,{window:{location:{hostname,search:'?qa=lobby'}},localStorage:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)}});(auth as any).currentUser=null;return()=>{Object.assign(globalThis,{window:previous.window,localStorage:previous.localStorage});(auth as any).currentUser=previous.user}}
test('local QA only fabricates named fixtures; a new real training ID must have a stored recording',async()=>{
 const restore=browser('terminal.local')
 try{assert.ok((await getReplayWithSource('QA01')).recording);const missing=await getReplayWithSource('TRAIN-real-local-case','training');assert.equal(missing.recording,null);assert.equal(missing.status,'missing');assert.equal(await saveReplay('TRAIN-real-local-case',tape,'training'),false,'without IndexedDB, local QA must report storage failure rather than pretend to save')
 const record:BattleRecord={id:'TRAIN-real-local-case',roomCode:'TRAIN-real-local-case',side:'blue',opponentName:'AI',mapId:'flat-v1',outcome:'abandoned',reason:'abandoned',ownLosses:0,enemyLosses:0,durationSeconds:1,finishedAt:10,replayAvailable:false,mode:'training',difficulty:'basic'};await recordTraining(record,'local-qa');assert.ok((await getTrainingRecords()).some(r=>r.id===record.id&&r.outcome==='abandoned'))
 }finally{restore()}
})
test('production host with qa query still requires an account for replay saves and training reads',async()=>{
 const restore=browser('production.example')
 try{await assert.rejects(saveReplay('TRAIN-must-auth',tape,'training'),/войти в аккаунт/);await assert.rejects(getReplayWithSource('TRAIN-must-auth','training'),/войти в аккаунт/);await assert.rejects(recordTraining({} as BattleRecord,'local-qa'),/войти в аккаунт/)}finally{restore()}
})
