import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {inferFiringCell,observeFiringLine} from '../src/game/tactics/counterbattery'
import {initGameState} from '../src/core/mechanics/mechanic1/init'
import {createMatchConfig} from '../src/core/match'
import {defaultTactic,validateTactic} from '../src/game/tactics/domain'
import {emptyAcademy,ACADEMY_RULES} from '../src/game/academy/domain'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'
import {ensureCounterbatteryReferral} from '../server/counterbattery-referral'
import {archiveAcademyState} from '../server/academy-history.mjs'
import {submitTacticalCandidate} from '../server/tactical-candidates'
import {tacticalTables} from '../server/tactics'
import frozen from '../verification/counterbattery/frozen.json'
import certificate from '../verification/counterbattery/certificate.json'

const point=(x:number,y:number,at:number)=>({id:'shell:1',x,y,at})
test('the firing line has to resolve to one cell from two consecutive visible sightings of one shell',()=>{
 const a=point(3,2,1),b=point(3.2,2.4,1.05)
 assert.deepEqual(inferFiringCell(a,b,'blue',[0,9]),{x:2,y:0})
 assert.equal(inferFiringCell(a,{...b,id:'shell:2'},'blue',[0,9]),undefined)
 assert.equal(inferFiringCell(a,{...b,at:2},'blue',[0,9]),undefined)
 assert.equal(inferFiringCell(point(0,6,1),point(0,6.6,1.05),'blue',[0,9]),undefined)
 const state=initGameState('blue',{match:createMatchConfig('flat-v1','blue',7)}),memory:any={}
 state.blueBases=[];state.outposts=[];state.columns=[];state.blueArt.hp=0
 state.projectiles=[{id:'shell:1',side:'red',arrived:false,x:a.x,y:a.y,get tx(){throw Error('private aim was accessed')},get ty(){throw Error('private aim was accessed')}} as any]
 state.time=a.at;observeFiringLine(state,'blue',memory)
 state.projectiles[0].x=b.x;state.projectiles[0].y=b.y
 state.time=b.at;observeFiringLine(state,'blue',memory)
 assert.equal(memory.counterOrigin,undefined)
})
test('counterbattery is opt-in and only valid for the observed-gun attack branch',()=>{
 const p=defaultTactic('friendly:7','battalion'),gun=p.branches.find(b=>b.when==='gun_seen')!
 assert.ok(!gun.counterBattery)
 gun.counterBattery=true;assert.equal(validateTactic(p).branches.find(b=>b.when==='gun_seen')!.counterBattery,true)
 assert.throws(()=>validateTactic({...p,mode:'brigade'}))
 gun.action='regroup';assert.throws(()=>validateTactic(p))
})
test('authorized owner replay yields one fresh lab-priority recheck beside an ordinary active candidate, with no imported result',async t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close())
 for(const f of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync('drizzle/'+f,'utf8'))
 const prepare=(q:string,v:any[]=[]):any=>({bind:(...a:any[])=>prepare(q,a),first:async()=>sql.prepare(q).get(...v)??null,all:async()=>({results:sql.prepare(q).all(...v)}),run:async()=>({meta:{changes:Number(sql.prepare(q).run(...v).changes)}})})
 const db={prepare,async batch(ss:any[]){sql.exec('BEGIN');try{const result=[];for(const s of ss)result.push(await s.run());sql.exec('COMMIT');return result}catch(e){sql.exec('ROLLBACK');throw e}}}
 const state=emptyAcademy();state.background=true
 const uid='own';await archiveAcademyState(db,uid,state,100);await tacticalTables(db)
 sql.prepare('INSERT INTO brigade_briefings(uid,payload,version,updated_at) VALUES(?,?,1,0)').run(uid,JSON.stringify({group:frozen.tuning,personal:{}}))
 const general=defaultTactic('friendly:7','battalion'),ordinary=structuredClone(general)
 ordinary.branches[0].percent-=1
 await submitTacticalCandidate(db,uid,{requestId:'other-normal-candidate',commander:'friendly:7',mode:'battalion',expected:1,plan:ordinary},100)
 const view={...state,tournaments:[{id:'legacy-season-layout',results:[{fixture:{index:84,seed:1592486456,mapId:'flat-v1',blue:'enemy:6',red:'friendly:7'},endReason:'captured',visual:{ref:'real-archive-ref',seed:1592486456,complete:true,chunks:1},tacticalExecution:{'friendly:7':{planId:general.id,version:general.version}}}]}]} as any
 const insert=(owner:string)=>sql.prepare("INSERT INTO academy_history(uid,kind,id,payload,created_at,archived_at) VALUES(?,'visual','real-archive-ref:0',?,0,0)").run(owner,JSON.stringify({index:0,seed:1592486456,mapId:'flat-v1',orders:[{side:'blue',type:'artillery',seconds:9.5,to:[4,10]}]}))
 insert('foreign')
 const rows=()=>sql.prepare("SELECT status,payload FROM tactical_candidates WHERE uid=? AND json_type(payload,'$.reviewed.labProof')='object'").all(uid) as any[]
 const receipt=()=>JSON.parse(sql.prepare("SELECT payload FROM academy_history WHERE uid=? AND kind='lab-referral'").get(uid)!.payload as string)
 await ensureCounterbatteryReferral(db,uid,state,140);assert.match(receipt().reason,/матч №85 пока не найден/)
 await ensureCounterbatteryReferral(db,uid,view,200);assert.equal(rows().length,0);assert.match(receipt().reason,/часть 1/);assert.equal(receipt().cursor,0)
 insert(uid);
 const update=sql.prepare('UPDATE brigade_briefings SET payload=? WHERE uid=?')
 update.run(JSON.stringify({group:{...frozen.tuning,aggression:10},personal:{}}),uid)
 await ensureCounterbatteryReferral(db,uid,view,300);assert.match(receipt().reason,/Числовой профиль/);assert.equal(receipt().cursor,1);assert.equal(rows().length,0)
 update.run(JSON.stringify({group:frozen.tuning,personal:{}}),uid);await ensureCounterbatteryReferral(db,uid,view,400);await ensureCounterbatteryReferral(db,uid,view,500)
 assert.equal(rows().length,1);const row=rows()[0],p=JSON.parse(row.payload)
 assert.equal(receipt().status,'submitted');assert.equal(receipt().reason,undefined)
 assert.equal(p.candidate.mapId,'flat-v1');assert.equal(p.candidate.mode,'battalion')
 assert.equal(row.status,'queued');assert.equal(p.turnAt,0);assert.equal(p.checkpoint.rows.length,0);assert.equal(p.checkpoint.result,undefined)
 // The certificate binds the policy:11 measurement; a fresh recheck is bound to the current rules.
 assert.equal(p.reviewed.labProof.comparisonHash,tacticalContentHash([{...frozen.base,mapId:'flat-v1',version:1,basedOn:frozen.base.id},frozen.candidate.branches,frozen.candidate.settings,ACADEMY_RULES]));assert.notEqual(certificate.comparisonHash,p.reviewed.labProof.comparisonHash);assert.equal(p.reviewed.labProof.digest,certificate.digest);assert.equal(p.reviewed.matchId,'legacy-season-layout:84');assert.match(p.reviewed.evidenceIds[0],/9.5:artillery/)
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM tactical_plans WHERE uid=?').get(uid)!.n,0)
})
