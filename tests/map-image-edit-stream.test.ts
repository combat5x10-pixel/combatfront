import test from 'node:test'
import assert from 'node:assert/strict'
import {consumeImageEdit} from '../server/map-image-edit-stream.mjs'

const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64')
// RIFF length is checked against every received byte, including final padding.
webp.writeUInt32LE(webp.length-8,4)
const png = Buffer.from('89504e470d0a1a0a0000000d49484452','hex')
function response(source: Iterable<string>, media='text/event-stream', width=11){
  const iterator=source[Symbol.iterator]()
  const encoder=new TextEncoder()
  let pending=''
  return new Response(new ReadableStream({
    pull(c){
      while(!pending){
        const next=iterator.next()
        if(next.done){c.close();return}
        pending=next.value
      }
      c.enqueue(encoder.encode(pending.slice(0,width)))
      pending=pending.slice(width)
    },
    cancel(){iterator.return?.()},
  },{highWaterMark:0}),{headers:{'Content-Type':media}})
}
const result=async(blob:Blob)=>Buffer.from(await blob.arrayBuffer())

test('confirmed edit preview and final share the same stream and may have distinct formats',async()=>{
  const events=[': heartbeat\r\n\r\n',
    'event: image_edit.partial_image\r\ndata: '+JSON.stringify({partial_image_index:0,b64_json:png.toString('base64'),type:'image_edit.partial_image'})+'\r\n\r\n',
    'data: '+JSON.stringify({b64_json:webp.toString('base64'),type:'image_edit.completed'})+'\n\n']
  const seen:Uint8Array[]=[]
  const final=await consumeImageEdit(response(events,'text/event-stream; charset=utf-8',1),{
    async onPreview(blob:Blob,event:any){seen.push(await result(blob));assert.equal(blob.type,'image/png');assert.equal(event.partial_image_index,0)},
    onFinal:result,
  })
  assert.deepEqual(seen,[png]);assert.deepEqual(final,webp)
})
test('provider errors after a partial, SSE truncation and incomplete final are never counted as ready',async()=>{
  const options={onFinal:()=>assert.fail('No final image expected')}
  await assert.rejects(consumeImageEdit(response(['data: {"type":"error","code":"moderation_blocked"}\n\n']),options),{providerCode:'moderation_blocked'})
  await assert.rejects(consumeImageEdit(response(['data: {"type":"image_edit.completed","b64_json":"UklG']),options),/неполный/)
  await assert.rejects(consumeImageEdit(response(['data: {"type":"image_edit.completed","b64_json":"QQ=="}\n\n']),options),/повреждённое/)
  await assert.rejects(consumeImageEdit(response(['data: [DONE]\n\n']),options),/без готового/)
})
test('normal JSON response from a nonstreaming proxy or provider is saved as final',async()=>{
  assert.deepEqual(await consumeImageEdit(response([JSON.stringify({created:1234,data:[{b64_json:webp.toString('base64')}]})],'application/json',1),{onFinal:result}),webp)
})
test('large direct completed image is decoded with bounded transport and metadata memory',async()=>{
  const size=8*1024*1024+17,large=Buffer.alloc(size,125)
  large.write('RIFF',0);large.writeUInt32LE(size-8,4);large.write('WEBP',8)
  function* fragments(){
    yield 'data: {"b64_json":"'
    for(let offset=0;offset<large.length;offset+=12288)yield large.subarray(offset,offset+12288).toString('base64')
    yield '","type":"image_edit.completed","usage":{"total_tokens":12}}\n\n'
  }
  const final=await consumeImageEdit(response(fragments(),'text/event-stream',17000),{onFinal:result})
  assert.deepEqual(final,large)
})
