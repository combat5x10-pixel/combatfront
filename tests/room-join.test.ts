import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createMatchConfig} from '../src/core/match'
import {claimWaitingRoom,type RoomJoinTransport} from '../src/firebase/roomJoin'

const NOW=1_750_000_000_000
const presence=(uid:string)=>({uid,connected:true,lastSeen:NOW,nickname:uid})
const waiting=()=>({status:'waiting',createdAt:NOW-1000,createdBy:'host',nickname:'Host',creatorSide:'blue',
 mechanic:'mechanic1',config:createMatchConfig('flat-v1','blue',12345),players:{blue:presence('host')}})
const playing=(uid='guest')=>({...waiting(),status:'playing',players:{blue:presence('host'),red:presence(uid)}})
const flush=()=>new Promise<void>(resolve=>queueMicrotask(resolve))

function server(value:unknown=waiting()){
 let current=value,active=0,stopped=0,writes=0,transactions=0
 const options:unknown[]=[]
 const input=(uid='guest',overrides:Partial<RoomJoinTransport>={}):RoomJoinTransport=>({
  code:'AB23',uid,nickname:uid,now:()=>NOW,timeoutMs:1000,checkMapAccess:async()=>{},
  listen:(next)=>{active++;queueMicrotask(()=>next(current));return ()=>{active--;stopped++}},
  transact:async(update,option)=>{
   transactions++;options.push(option)
   // Both clients can read the original room; the server serializes atomic claims.
   await flush()
   assert.ok(active>0,'complete listener must remain live during transaction')
   const next=update(current)
   if(next!==undefined){current=next;writes++}
   return {committed:next!==undefined,snapshot:{val:()=>current}}
  },...overrides,
 })
 return {input,get current(){return current},get active(){return active},get stopped(){return stopped},
  get writes(){return writes},get transactions(){return transactions},options}
}

test('joining retains complete listener and suppresses speculative events while preserving raw room fields',async()=>{
 const raw={...waiting(),futureMetadata:{revision:7},sync:{checkpoint:'keep'},replay:{chunks:{a:'keep'}},
  players:{blue:{...presence('host'),futurePresence:'keep'}}}
 const s=server(raw)
 const result=await claimWaitingRoom(s.input())
 assert.equal(result.side,'red')
 assert.equal(result.room.players.red?.uid,'guest')
 assert.deepEqual(s.options,[{applyLocally:false}])
 assert.deepEqual((s.current as typeof raw).futureMetadata,raw.futureMetadata)
 assert.deepEqual((s.current as typeof raw).sync,raw.sync)
 assert.deepEqual((s.current as typeof raw).replay,raw.replay)
 assert.deepEqual((s.current as typeof raw).players.blue,raw.players.blue)
 assert.equal(s.writes,1);assert.equal(s.active,0);assert.equal(s.stopped,1)
})

test('two distinct guests racing for one seat produce exactly one stored guest',async()=>{
 const s=server()
 const results=await Promise.allSettled([claimWaitingRoom(s.input('guest-a')),claimWaitingRoom(s.input('guest-b'))])
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1)
 const rejected=results.find(result=>result.status==='rejected') as PromiseRejectedResult
 assert.match(rejected.reason.message,/В этот бой уже вошёл другой игрок/)
 assert.equal(s.writes,1);assert.equal(s.active,0);assert.equal(s.stopped,2)
})

test('two tabs of the same account can both resume the single committed guest seat',async()=>{
 const s=server()
 const results=await Promise.all([claimWaitingRoom(s.input()),claimWaitingRoom(s.input())])
 assert.deepEqual(results.map(result=>result.side),['red','red'])
 assert.equal(s.writes,1);assert.equal(s.active,0);assert.equal(s.stopped,2)
})

test('retry after a lost response restores same-account guest without rewriting active history',async()=>{
 const raw={...playing(),sync:{checkpoint:'keep'},moves:{a:'keep'},replay:{chunks:{a:'keep'}}}
 const s=server(raw)
 const result=await claimWaitingRoom(s.input())
 assert.equal(result.side,'red');assert.deepEqual(result.room.config,raw.config)
 assert.equal(s.current,raw);assert.equal(s.transactions,0);assert.equal(s.writes,0)
 assert.equal(s.active,0);assert.equal(s.stopped,1)
})

test('guest side follows the creator side, including restored red-host rooms',async()=>{
 const raw=waiting()
 const config=createMatchConfig('flat-v1','red',12345)
 const s=server({...raw,creatorSide:'red',config,players:{red:presence('host')}})
 const result=await claimWaitingRoom(s.input())
 assert.equal(result.side,'blue');assert.equal(result.room.players.blue?.uid,'guest')
 assert.equal(s.active,0)
})

for(const [name,value,uid,error] of [
 ['missing',null,'guest','Бой с таким кодом не найден'],
 ['malformed',{status:'waiting'},'guest','Данные боя повреждены или несовместимы'],
 ['own host',waiting(),'host','Нельзя войти в созданный вами бой'],
 ['occupied',playing('other'),'guest','В этот бой уже вошёл другой игрок'],
 ['finished',{...playing(),status:'finished'},'guest','Бой уже начат или завершён'],
 ['expired',{...waiting(),createdAt:NOW-31*60*1000},'guest','Бой больше недоступен'],
 ['offline host',{...waiting(),players:{blue:{...presence('host'),connected:false}}},'guest','Бой больше недоступен'],
] as const){
 test(`${name} room reports the actual reason and releases its listener`,async()=>{
  const s=server(value)
  await assert.rejects(claimWaitingRoom(s.input(uid)),{message:error})
  assert.equal(s.transactions,0);assert.equal(s.active,0);assert.equal(s.stopped,1)
 })
}

test('a room deleted during map-access checks is never recreated from the initial snapshot',async()=>{
 const s=server()
 let attempted:unknown='unset'
 await assert.rejects(claimWaitingRoom(s.input('guest',{
  transact:async update=>{attempted=update(null);return {committed:false,snapshot:{val:()=>null}}},
 })),{message:'Бой с таким кодом не найден'})
 assert.equal(attempted,undefined);assert.equal(s.active,0);assert.equal(s.stopped,1)
})

test('an uncommitted transaction on a still-waiting room is not mislabeled as occupied',async()=>{
 const s=server()
 await assert.rejects(claimWaitingRoom(s.input('guest',{
  transact:async()=>({committed:false,snapshot:{val:()=>s.current}}),
 })),{message:'Состояние боя изменилось во время чтения. Повторите попытку.'})
 assert.equal(s.active,0);assert.equal(s.stopped,1)
})

test('map access and Firebase permission failures propagate unchanged and release listeners',async()=>{
 for(const source of ['map','transaction','listener']){
  const denied=Object.assign(new Error('PERMISSION_DENIED: test access denied'),{code:'PERMISSION_DENIED'})
  const s=server()
  let stopped=0
  const overrides:Partial<RoomJoinTransport>=source==='map'?{checkMapAccess:async()=>{throw denied}}:
   source==='transaction'?{transact:async()=>{throw denied}}:
   {listen:(_next,error)=>{queueMicrotask(()=>error(denied));return ()=>{stopped++}}}
  await assert.rejects(claimWaitingRoom(s.input('guest',overrides)),error=>error===denied)
  assert.equal(source==='listener'?stopped:s.stopped,1)
  assert.equal(s.active,0)
 }
})

test('offline first snapshot times out and releases the pending listener',async()=>{
 let stopped=0
 const s=server()
 await assert.rejects(claimWaitingRoom(s.input('guest',{
  timeoutMs:5,listen:()=>()=>{stopped++},
 })),/Не удалось связаться с сервером/)
 assert.equal(stopped,1);assert.equal(s.transactions,0)
})

test('timeout while checking map access cannot start a late claim',async()=>{
 let finish!:()=>void
 const s=server()
 await assert.rejects(claimWaitingRoom(s.input('guest',{
  timeoutMs:5,checkMapAccess:()=>new Promise<void>(resolve=>{finish=resolve}),
 })),/Не удалось связаться с сервером/)
 assert.equal(s.active,0);assert.equal(s.stopped,1)
 finish();await flush();await flush()
 assert.equal(s.transactions,0)
})

test('timeout releases listener and disables transaction retries; late commit is recovered by same-UID retry',async()=>{
 const s=server()
 let retry!:(value:unknown)=>unknown,finish!:(value:{committed:boolean;snapshot:{val():unknown}})=>void
 await assert.rejects(claimWaitingRoom(s.input('guest',{
  timeoutMs:5,transact:update=>{
   retry=update
   assert.ok(update(waiting()),'the original request may already be in flight')
   return new Promise(resolve=>{finish=resolve})
  },
 })),/Не удалось связаться с сервером/)
 assert.equal(s.active,0);assert.equal(s.stopped,1)
 assert.equal(retry(waiting()),undefined,'timed-out attempts cannot issue a retry write')
 const committed=playing()
 finish({committed:true,snapshot:{val:()=>committed}});await flush()
 const retryServer=server(committed)
 const resumed=await claimWaitingRoom(retryServer.input())
 assert.equal(resumed.side,'red');assert.equal(retryServer.writes,0)
})
