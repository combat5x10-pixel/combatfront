import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {addBattleJournalRules} from '../scripts/build-firebase-battle-journal-rules.mjs'
import {buildFirebaseV2Rules} from '../scripts/build-firebase-v2-rules.mjs'
import {RulesSnapshot,evaluateRules,treeValid} from './firebase-rules-harness'

const active=JSON.parse(readFileSync('database.rules.json','utf8'))
const room=active.rules.rooms.$roomId,journal=room.journal.$epochId
/** A live room as the Realtime Database holds it; `host` is the authenticated harness user. */
const liveRoom=(status='playing',hostUid='host')=>({status,config:{hostSide:'blue'},players:{blue:{uid:hostUid},red:{uid:'guest'}},
 moves:{'-Mguest1':{side:'red',type:'deploy',payload:{fromX:4,fromY:2,toX:4,toY:8,percentage:50},sideSeq:1,issuedTick:10,protocolRevision:2,timestamp:1}}})
const NOW=1_800_000_000_000,header={v:1,t:0,b:0,r:0,x:1,k:0,a:1,at:NOW}
/** newData for a write at rooms/ABCD/journal/E/<path>, as a child of the whole new database. */
function newAt(roomValue:any,path:string,value:any){
 const next=structuredClone(roomValue);next.journal??={};next.journal.E??={}
 const parts=path.split('/');let cursor=next.journal.E
 for(const part of parts.slice(0,-1))cursor=cursor[part]??={}
 cursor[parts.at(-1)!]=value
 return new RulesSnapshot({rooms:{ABCD:next}}).child('rooms').child('ABCD').child('journal').child('E').child(path)
}
const allowed=(rule:any,roomValue:any,path:string,value:any,old:any=null)=>{
 const data=newAt(roomValue,path,value),root={rooms:{ABCD:roomValue}}
 return evaluateRules(rule['.write'],data,old,root,{$epochId:'E',$entry:path.split('/').at(-1)!})&&treeValid(rule,data,old,root,{$epochId:'E',$entry:path.split('/').at(-1)!})
}

test('the active ruleset is the idempotent journal migration and every candidate keeps it',()=>{
 assert.deepEqual(addBattleJournalRules(active),active)
 for(const file of ['rules/database.v2.rules.json','rules/database.v2-paused.rules.json','rules/database.exhaustion.rules.json']){
  const candidate=JSON.parse(readFileSync(file,'utf8'))
  assert.deepEqual(candidate.rules.rooms.$roomId.journal,room.journal,file)
  assert.deepEqual(candidate.rules._capabilities.battleJournalV1,{'.read':'auth != null','.write':false,'.validate':false})
 }
 assert.deepEqual(buildFirebaseV2Rules(active).rules.rooms.$roomId.journal,room.journal)
 assert.deepEqual(Object.keys(room).slice(-2),['journal','$other'],'the closed room schema stays closed')
})

test('v207 move and result writes are unchanged by the migration',()=>{
 const previous=JSON.parse(execFileSync('git',['show','0990ded:database.rules.json'],{encoding:'utf8'}))
 const before=previous.rules.rooms.$roomId
 for(const key of Object.keys(before))assert.deepEqual(room[key],before[key],key)
 assert.deepEqual(active.rules.profiles,previous.rules.profiles)
})

test('only the host appends a header while the room is playing; it is immutable and server-timestamped',t=>{
 t.mock.method(Date,'now',()=>NOW)
 assert.equal(allowed(journal.h,liveRoom(),'h',header),true)
 assert.equal(allowed(journal.h,liveRoom('playing','someone-else'),'h',header),false,'guest cannot write the schedule')
 assert.equal(allowed(journal.h,liveRoom('finished'),'h',header),false,'closed once the room is finished')
 assert.equal(allowed(journal.h,liveRoom('waiting'),'h',header),false)
 assert.equal(allowed(journal.h,liveRoom(),'h',header,header),false,'no overwrite')
 assert.equal(allowed(journal.h,liveRoom(),'h',{...header,at:1}),false,'client clock is not accepted')
 assert.equal(allowed(journal.h,liveRoom(),'h',{...header,extra:1}),false)
 assert.equal(allowed(journal.h,liveRoom(),'h',{...header,x:2}),false)
})

test('schedule entries must reference an existing order of the same room and follow the epoch start',()=>{
 const r={...liveRoom(),journal:{E:{h:{...header,t:5}}}}
 assert.equal(allowed(journal.e.$entry,r,'e/000000',{m:'-Mguest1',t:12}),true)
 assert.equal(allowed(journal.e.$entry,r,'e/000000',{m:'-Mmissing',t:12}),false)
 assert.equal(allowed(journal.e.$entry,r,'e/000000',{m:'-Mguest1',t:4}),false)
 assert.equal(allowed(journal.e.$entry,r,'e/0',{m:'-Mguest1',t:12}),false)
 assert.equal(allowed(journal.e.$entry,r,'e/000000',{m:'-Mguest1',t:12},{m:'-Mguest1',t:12}),false)
 assert.equal(allowed(journal.e.$entry,liveRoom(),'e/000000',{m:'-Mguest1',t:12}),false,'header first')
 assert.equal(allowed(journal.e.$entry,{...r,status:'finished'},'e/000000',{m:'-Mguest1',t:12}),false)
 // The host's own order and its entry are one atomic multi-path update.
 const hostMove={side:'blue',type:'art_move',payload:{toX:3,toY:19},sideSeq:1,issuedTick:12,protocolRevision:2,timestamp:1}
 const both={...r,moves:{...r.moves,'-Mhost1':hostMove}}
 assert.equal(allowed(journal.e.$entry,{...r},'e/000000',{m:'-Mhost1',t:12}),false)
 const data=newAt(both,'e/000000',{m:'-Mhost1',t:12})
 assert.equal(treeValid(journal.e.$entry,data,null,{rooms:{ABCD:r}},{$epochId:'E',$entry:'000000'}),true)
 const moveRule=room.moves.$moveId,moveData=new RulesSnapshot({rooms:{ABCD:both}}).child('rooms/ABCD/moves/-Mhost1')
 assert.equal(evaluateRules(moveRule['.write'],moveData,null,{rooms:{ABCD:r}},{$moveId:'-Mhost1'}),true,'the host may log its own side')
 assert.equal(treeValid(moveRule,moveData,null,{rooms:{ABCD:r}},{$moveId:'-Mhost1'}),true)
})

test('the final host hash is a 64-hex SHA-256',()=>{
 const r={...liveRoom(),journal:{E:{h:header}}}
 assert.equal(allowed(journal.f,r,'f',{t:100,h:'a'.repeat(64)}),true)
 assert.equal(allowed(journal.f,r,'f',{t:100,h:'A'.repeat(64)}),false)
 assert.equal(allowed(journal.f,r,'f',{t:100,h:'a'.repeat(63)}),false)
})
