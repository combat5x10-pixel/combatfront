import test from 'node:test'
import assert from 'node:assert/strict'
import {readMapArtEvent, storeMapArtPreview} from '../server/map-art-events.mjs'

const encoder = new TextEncoder()
function feed(parts: Iterable<string>, split = 16384) {
  const iterator = parts[Symbol.iterator]()
  let current = '', cancelled = false
  const response = new Response(new ReadableStream({
    pull(controller) {
      while (!current) {
        const next = iterator.next()
        if (next.done) {controller.close(); return}
        current = next.value
      }
      controller.enqueue(encoder.encode(current.slice(0, split)))
      current = current.slice(split)
    },
    cancel() {cancelled = true; iterator.return?.()},
  }, {highWaterMark:0}))
  return {response,cancelled:()=>cancelled}
}

test('background job creation is recoverable from sequence zero and closes the original request', async () => {
  const source = feed([': ping\r\n\r\ndata: {"type":"keepalive"}\r\n\r\n',
    'event: response.created\r\ndata: {"type":"response.created",\r\ndata: "sequence_number":0,"response":{"id":"resp_example","status":"queued"}}\r\n\r\n',
    'data: {"type":"response.in_progress","sequence_number":1}\r\n\r\n'], 1)
  assert.deepEqual(await readMapArtEvent(source.response), {kind:'created',responseId:'resp_example',stage:'queued',providerState:'queued',sequence:0})
  assert.ok(source.cancelled())
})

test('worker receives a real WebP preview, even with fields after a large split image, retaining its resume position', async () => {
  const bytes = Buffer.alloc(300001, 0xff)
  bytes.write('RIFF',0); bytes.writeUInt32LE(bytes.length-8,4); bytes.write('WEBP',8)
  const b64 = bytes.toString('base64')
  const source = feed(['event: response.image_generation_call.partial_image\n',
    'data: {"item_id":"ig_fixture","partial_image_b64":"', b64,
    '","partial_image_index":0,"output_format":"webp","sequence_number":37,"type":"response.image_generation_call.partial_image"}\n\n'], 379)
  const starts: string[] = []
  let stored: Uint8Array | undefined
  const store = {async put(_key:string,body:Blob,options:any) {
    assert.equal(options.httpMetadata.contentType,'image/webp')
    stored = new Uint8Array(await body.arrayBuffer());return {}
  }}
  const result = await readMapArtEvent(source.response, {
    onImageStart:(field:string) => starts.push(field), savePreview:(parts:AsyncIterable<string>) => storeMapArtPreview(parts, store, 'preview'),
  })
  assert.deepEqual(result, {kind:'preview',providerState:'drawing',sequence:37})
  assert.deepEqual(starts,['partial_image_b64'])
  assert.ok(stored && bytes.equals(stored))
})

test('take completion metadata after dropping a repeated multi-megabyte final image, then cancel the stream', async () => {
  function* completed() {
    yield 'event: response.completed\ndata: {"response":{"id":"resp_example","status":"completed","output":[{"type":"image_generation_call","result":"'
    const window = 'a'.repeat(16384)
    for (let n=0; n<768; n++) yield window
    yield '"}]},"sequence_number":29,"type":"response.completed"}\n\n'
  }
  const source = feed(completed())
  assert.deepEqual(await readMapArtEvent(source.response), {kind:'completed',providerState:'completed',sequence:29})
  assert.ok(source.cancelled())
})

test('explicit provider failure carries the code and cursor, while cut-off frames cannot advance it', async () => {
  const failed = feed(['data: {"type":"response.failed","response":{"error":{"code":"rate_limit_exceeded"}},"sequence_number":11}\n\n'])
  assert.deepEqual(await readMapArtEvent(failed.response), {kind:'failed',code:'rate_limit_exceeded',sequence:11})
  const cut = feed(['data: {"type":"response.image_generation_call.partial_image","sequence_number":12,"partial_image_b64":"AAAA'])
  await assert.rejects(readMapArtEvent(cut.response, {savePreview:(parts:AsyncIterable<string>) => storeMapArtPreview(parts,{},'preview')}), /неполный кадр/)
})

test('image-generation tool completion precedes response completion', async () => {
  const source = feed(['data: {"type":"response.image_generation_call.completed","item_id":"ig_fixture","output_index":0,"sequence_number":9}\n\n'])
  assert.deepEqual(await readMapArtEvent(source.response), {kind:'completed',providerState:'completed',sequence:9})
})

test('generation start follows the tool event, independent of generic reasoning, keepalives and replayed events', async () => {
  const events = [
    {type:'response.created',sequence_number:0,response:{id:'resp_test',status:'in_progress',created_at:1000}},
    {type:'response.in_progress',sequence_number:1},
    ...Array.from({length:180}, (_, i) => ({type:'response.output_text.delta',delta:'word',sequence_number:i+2})),
    {type:'keepalive',sequence_number:182},
    {type:'response.image_generation_call.generating',sequence_number:183},
  ]
  const stage=async (afterSequence:number)=>readMapArtEvent(feed(events.map(event=>'data: '+JSON.stringify(event)+'\n\n')).response,{afterSequence})
  assert.deepEqual(await stage(-1),{kind:'created',stage:'rendering',providerState:'processing',sequence:0,responseId:'resp_test',providerCreatedAt:1000000})
  assert.deepEqual(await stage(0),{kind:'progress',stage:'rendering',providerState:'processing',sequence:1})
  assert.deepEqual(await stage(1),{kind:'progress',stage:'rendering',providerState:'drawing',sequence:183})
  const final=feed(['data: {"type":"response.completed","response":{"created_at":1000,"completed_at":1010},"sequence_number":185}\n\n'])
  assert.deepEqual(await readMapArtEvent(final.response),{kind:'completed',providerState:'completed',sequence:185,providerCreatedAt:1000000,providerCompletedAt:1010000})
})

test('PNG and JPEG partials use the stored binary format even without an SSE output_format field', async () => {
  for(const [mime,hex] of [['image/png','89504e470d0a1a0a0000000d49484452'],['image/jpeg','ffd8ffe000104a464946000101000001']]){
    const image=Buffer.from(hex,'hex')
    let stored=''
    const bucket={async put(_path:string,blob:Blob,options:any){
      assert.equal(blob.type,mime);assert.equal(options.httpMetadata.contentType,mime)
      stored=Buffer.from(await blob.arrayBuffer()).toString('hex');return {}
    }}
    const frame=feed(['data: '+JSON.stringify({type:'response.image_generation_call.partial_image',partial_image_b64:image.toString('base64'),sequence_number:24})+'\n\n'],1)
    assert.deepEqual(await readMapArtEvent(frame.response,{savePreview:(parts:AsyncIterable<string>)=>storeMapArtPreview(parts,bucket,'preview')}),
      {kind:'preview',providerState:'drawing',sequence:24})
    assert.equal(stored,hex)
  }
})

test('unsupported and oversized preview data is drained without hiding later job completion', async () => {
  function* preview(oversized:boolean) {
    yield 'data: {"type":"response.image_generation_call.partial_image","partial_image_b64":"'
    for(let i=0;i<(oversized?690:1);i++)yield 'A'.repeat(16384)
    yield '","sequence_number":80}\n\n'
    yield 'data: {"type":"response.completed","sequence_number":90}\n\n'
  }
  const bucket={put(){throw Error('Invalid preview should not reach R2')}}
  const savePreview=(parts:AsyncIterable<string>)=>storeMapArtPreview(parts,bucket,'unused')
  for (const oversized of [true,false]) {
    assert.deepEqual(await readMapArtEvent(feed(preview(oversized)).response,{savePreview}),{kind:'progress',stage:'rendering',providerState:'drawing',sequence:80})
  }
  assert.deepEqual(await readMapArtEvent(feed(preview(false)).response,{afterSequence:80, savePreview}),{kind:'completed',providerState:'completed',sequence:90})
})
