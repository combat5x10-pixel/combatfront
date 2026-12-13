import {createRequire} from 'node:module'
import {createInterface} from 'node:readline'
import {execFileSync} from 'node:child_process'
import {writeFileSync,mkdirSync,renameSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {assertStagingOrigin} from './support.mjs'
const {fetch,EnvHttpProxyAgent}=createRequire(import.meta.url)('undici')
const args=Object.fromEntries(process.argv.slice(2).map(s=>{const[k,...v]=s.replace(/^--/,'').split('=');return[k,v.join('=')||'true']}))
if(!args.url||!args.out||!args.expectedSourceHash)throw Error('Required --url=<private staging origin> --expectedSourceHash=<candidate> --out=<JSON> [--credentialsStdin=true]')
const origin=assertStagingOrigin(args.url),out=resolve(args.out),controller=new AbortController(),agent=new EnvHttpProxyAgent()
let stopping=false
for(const signal of['SIGINT','SIGTERM'])process.on(signal,()=>{stopping=true;controller.abort()})
if(args.credentialsStdin&&process.stdin.isTTY){execFileSync('stty',['-echo'],{stdio:['inherit','ignore','ignore']});console.log('Ready for load-test credential JSON on stdin (input is hidden).')}
const credentials=args.credentialsStdin?JSON.parse(await new Promise(resolveLine=>{const lines=createInterface({input:process.stdin,terminal:false});lines.once('line',line=>{lines.close();resolveLine(line)})})):{}
const key=credentials.key??process.env.LOADTEST_KEY,rawToken=credentials.bypass??process.env.SITES_SERVICE_TOKEN
if(!key||!rawToken)throw Error('Both private staging credentials are required')
const token=rawToken.startsWith('Bearer ')?rawToken:'Bearer '+rawToken
const prefix='loadtest-v193-admission-'+Date.now().toString(36)
const players=Array.from({length:3},(_,n)=>({uid:prefix+'-'+n,session:randomUUID()})),checks=[],cleanup=[],rooms=[]
let calls=0,error=null,mayCleanup=false
async function call(path,player,body,expected=[200]){
 if(stopping)throw Error('Operator cancelled admission smoke')
 if(++calls>35)throw Error('Admission smoke request budget exceeded')
 const start=performance.now(),res=await fetch(origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+player.uid,'x-loadtest-key':key,'OAI-Sites-Authorization':token,'x-combat-session':player.session,'content-type':'application/json','user-agent':'KOMBATCapacityAudit/193 (private-owner-staging)','x-combat-tactical-rules':'1','x-combat-terrain-rules':'2','x-combat-reserve-intake':'1','x-combat-artillery-mobility':'1','x-combat-brigade-forces':'1'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',dispatcher:agent,signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])})
 const text=await res.text();let data;try{data=JSON.parse(text)}catch{throw Error('Unexpected non-JSON response from '+path.split('?')[0])}
 // Track even an unexpected successful create: a failed rejection check must
 // still close the test-owned room in finally. Lost responses remain unknown.
 if(path==='/api/brigade/create'&&res.status===200&&/^B[A-HJ-NP-Z2-9]{5}$/.test(data?.code)&&!rooms.some(room=>room.code===data.code))rooms.push({code:data.code,host:player})
 if(!expected.includes(res.status))throw Error(`${path.split('?')[0]} returned ${res.status}, expected ${expected.join('/')}`)
 return{status:res.status,data,elapsedMs:performance.now()-start}
}
function check(name,condition,detail={}){checks.push({name,passed:!!condition,...detail});if(!condition)throw Error(name)}
const createBody={count:9,difficulty:'exam',officers:'people',seat:{side:'blue',sector:-1},nickname:'Admission smoke'}
try{
 const health=(await call('/__loadtest/health',players[0])).data
 check('isolated matching candidate',health.isolated&&health.sourceHash===args.expectedSourceHash&&health.admissionAvailable===true)
 const status=(await call('/api/admission',players[0])).data
 check('staging cap explicitly equals two',status.enabled===true&&status.limit===2)
 mayCleanup=true
 const settled=await Promise.allSettled(players.map(player=>call('/api/admission',player,{action:'claim',sessionId:player.session})))
 const rejectedClaim=settled.find(item=>item.status==='rejected');if(rejectedClaim)throw rejectedClaim.reason
 const claims=settled.map(item=>item.value)
 const admitted=players.filter((_,i)=>claims[i].data.admitted===true),queued=players.filter((_,i)=>claims[i].data.admitted===false)
 check('three concurrent claimants admit exactly two',admitted.length===2&&queued.length===1,{admitted:admitted.length,queued:queued.length})
 const [host,guest]=admitted,waiting=queued[0]
 const rejected=await call('/api/brigade/create',waiting,createBody,[429])
 check('queued new room is rejected',rejected.status===429)
 const stolen=await call('/api/admission',waiting,{action:'claim',sessionId:host.session},[403,429])
 check('another identity cannot claim existing lease',stolen.status===403||stolen.status===429)
 const stolenCreate=await call('/api/brigade/create',{...waiting,session:host.session},createBody,[403,429])
 check('another identity cannot use existing lease',stolenCreate.status===403||stolenCreate.status===429)
 const made=(await call('/api/brigade/create',host,createBody)).data
 await call('/api/brigade/'+made.code+'/join',guest,{side:'red',sector:-1,nickname:'Admission guest'})
 await call('/api/brigade/'+made.code+'/start',host,{})
 await call('/api/admission',host,{action:'release',sessionId:host.session})
 const promoted=(await call('/api/admission',waiting,{action:'claim',sessionId:waiting.session})).data
 check('released slot admits queued player',promoted.admitted===true)
 const existing=(await call('/api/brigade/'+made.code+'?version=-1&snapshot=packed',host)).data
 check('existing room read survives lease release',existing.status==='playing')
 const requestId=randomUUID(),command=(await call('/api/brigade/'+made.code+'/command',host,{requestId,command:{type:'cross',sector:0}})).data
 check('existing room command survives lease release',command.accepted===true&&command.requestId===requestId)
 const delivered=(await call('/api/brigade/'+made.code+'?after=0&version=-1&snapshot=packed',host)).data
 check('existing command remains readable',delivered.commands?.some(c=>c.requestId===requestId))
}catch(caught){error={name:caught.name,message:String(caught.message).slice(0,500)}}
finally{
 // Cleanup uses only authorized lifecycle endpoints for identities/rooms
 // created here. Cancellation deliberately makes no new cleanup writes.
 if(!stopping&&mayCleanup){for(const room of rooms){try{await call('/api/brigade/'+room.code+'/leave',room.host,{});cleanup.push({kind:'test-room-leave',passed:true})}catch(caught){cleanup.push({kind:'test-room-leave',passed:false,error:caught.message})}}
 for(const player of players){try{const released=(await call('/api/admission',player,{action:'release',sessionId:player.session})).data;cleanup.push({kind:'own-lease-release',passed:released.released===true})}catch(caught){cleanup.push({kind:'own-lease-release',passed:false,error:caught.message})}}}
 await agent.close()
}
const result={schema:1,kind:'isolated-admission-cap2-smoke',sourceHash:args.expectedSourceHash,origin,finishedAt:new Date().toISOString(),calls,passed:!error&&!stopping&&cleanup.every(c=>c.passed),cancelled:stopping,checks,cleanup,error,limitations:['Only isolated synthetic identities; real Firebase auth not measured','Lease expiry timing covered offline, not by this bounded HTTP smoke','Requires an otherwise idle dedicated fixture; pre-existing leases can cause a failed capacity assertion','A create accepted after a lost response has an unknown room code and cannot be lifecycle-cleaned by this bounded script','Lifecycle cleanup preserves room history; no tables or archives deleted']}
mkdirSync(dirname(out),{recursive:true});writeFileSync(out+'.tmp',JSON.stringify(result,null,2)+'\n');renameSync(out+'.tmp',out)
console.log(JSON.stringify({event:'admission-smoke-complete',file:out,passed:result.passed,calls,checks:checks.length,error}))
process.exitCode=result.passed?0:2
