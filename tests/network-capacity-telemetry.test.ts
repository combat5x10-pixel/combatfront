import test from 'node:test'
import assert from 'node:assert/strict'
import {networkDiagnostics,networkUpload,networkResponse,networkFailure} from '../src/game/networkDiagnostics'

test('traffic window counts all packets beyond latency sample cap and expires by clock',t=>{
 let clock=500000;t.mock.method(performance,'now',()=>clock)
 for(let i=0;i<500;i++){networkUpload(100);networkResponse(200,20,'app;dur=10, db;dur=8, db-sql;dur=1, db-exec;dur=2')}
 networkFailure()
 const d=networkDiagnostics()
 assert.equal(d.serializedUploadBytesLastMinute,50000)
 assert.equal(d.responseBytesLastMinute,100000)
 assert.equal(d.failedRequestsLastMinute,1)
 assert.equal(d.requestRoundTrip?.count,200)
 assert.equal(d.serverSql?.p95,1);assert.equal(d.serverDbExecution?.p95,2)
 clock+=61000
 const expired=networkDiagnostics()
 assert.equal(expired.serializedUploadBytesLastMinute,0)
 assert.equal(expired.responseBytesLastMinute,0)
 assert.equal(expired.failedRequestsLastMinute,0)
 assert.equal(expired.serverSql,null)
})

test('absent native database telemetry stays unknown',t=>{
 t.mock.method(performance,'now',()=>900000)
 networkResponse(20,30,'app;dur=10, db;dur=8')
 assert.equal(networkDiagnostics().serverSql,null)
 assert.equal(networkDiagnostics().serverDbExecution,null)
})
