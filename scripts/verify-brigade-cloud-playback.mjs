import assert from 'node:assert/strict';

/** Exercise the actual composed production routing, not a source-module import. */
export async function verifyBrigadeCloudPlayback({handleBrigadeRequest,AcademyServer}){
 const id='br-built-cloud-playback',uid='cloud-worker-owner';
 const sector={start:100,live:100,casualties:0,received:0,commands:0,artilleryMoves:0,signal:'normal',criticalSince:null,criticalSeconds:0,criticalReserve:0,criticalIncoming:0,firstDispatch:null,lastReinforcement:null,lastGunHp:9,gunLostAt:null,neutralizedBy:null,criticalCommands:0,criticalArtilleryMoves:0};
 const header={revision:1,archiveId:id,config:{count:3,seed:71,difficulty:'exam',officers:'ai'},mapIds:['brigade-3','brigade-4','brigade-5'],startSeconds:0,durationSeconds:1,winner:'blue',lostSectors:[],sectors:{blue:[sector,sector,sector],red:[sector,sector,sector]},sequence:0,sampleInterval:.1,nextSample:1,nextAudit:20,droppedCommands:0,droppedEvents:0,droppedFrames:0,reserve:{blue:0,red:0},inTransit:{blue:0,red:0},pendingArrivals:[]};
 const data=new Map([[`tactics/${uid}/${id}/manifest`,JSON.stringify({generation:'v3-worker-fixture',chunks:1,start:0,duration:1,metadata:{authoritative:true,playback:header}})],[`tactics/${uid}/${id}/v3-worker-fixture/0`,JSON.stringify({frames:[{seconds:0,packedForces:['','','']}],events:[]})]]);
 let reads=0;
 const db={prepare(sql){let args=[];return {bind(...values){args=values;return this},async first(){if(sql.includes('brigade_reports'))return args[0]===uid&&args[1]===id?{payload:JSON.stringify({id,count:3,side:'blue'})}:null;throw Error('Unexpected playback SQL: '+sql)}}}};
 const env={DB:db,REPLAYS:{async get(key){reads++;const text=data.get(key);return text===undefined?null:{size:Buffer.byteLength(text),text:async()=>text,json:async()=>JSON.parse(text)}}}};
 const call=(owner,body)=>handleBrigadeRequest(new Request('https://fixture.test/api/brigade/tactics',{method:'POST',headers:{Authorization:'Bearer playback-'+owner,'Content-Type':'application/json'},body:JSON.stringify({action:'replay-playback',id,...body})}),env,{verifyPlayer:async()=>({uid:owner,nickname:'Fixture'}),tactics:AcademyServer.handleTactics});
 let response=await call(uid,{});assert.equal(response.status,200);let result=await response.json();assert.deepEqual(result.header,header);
 response=await call(uid,{index:0,generation:result.generation});assert.equal(response.status,200);result=await response.json();assert.equal(result.block.frames[0].seconds,0);
 const before=reads;response=await call('foreign-owner',{});assert.equal(response.status,404);assert.equal(reads,before);
 data.delete(`tactics/${uid}/${id}/v3-worker-fixture/0`);response=await call(uid,{index:0,generation:'v3-worker-fixture'});assert.equal(response.status,503);
}
