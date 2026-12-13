import assert from 'node:assert/strict'
import test from 'node:test'
import {readMapArtProviderError,safeMapArtProviderError,mapArtProviderErrorMetadata} from '../server/map-art-provider-error.mjs'

test('provider diagnostics retain bounded identifiers and a known prompt limit without echoing request text',async()=>{
 const detail={code:'INVALID_ARGUMENT',type:'invalid_request_error',param:'prompt',message:'Prompt is too long. Maximum length is 32000 characters. Echo: SECRET data:image/jpeg;base64,AAA https://private.test/secret Bearer sk-secret'}
 const error=await readMapArtProviderError(Response.json({error:detail},{status:400,headers:{'x-request-id':'req_123-abc'}}))
 assert.deepEqual(error,{code:'INVALID_ARGUMENT',type:'invalid_request_error',param:'prompt',requestId:'req_123-abc',reason:'prompt_too_long',promptLimit:32000})
 assert.deepEqual(mapArtProviderErrorMetadata(error),{providerCode:'INVALID_ARGUMENT',providerErrorType:'invalid_request_error',providerParam:'prompt',providerRequestId:'req_123-abc',providerReason:'prompt_too_long',providerPromptLimit:'32000'})
 assert.doesNotMatch(JSON.stringify(error),/SECRET|data:image|https:|sk-secret|Echo/)
})

test('unknown provider messages are not persisted or guessed to be prompt limits',()=>{
 assert.deepEqual(safeMapArtProviderError({code:'INVALID_ARGUMENT',message:'SECRET entire prompt. Image size exceeds maximum dimensions.'}),{code:'INVALID_ARGUMENT'})
 assert.deepEqual(safeMapArtProviderError({code:'bad\nsecret',type:'https://secret',param:'data:image/jpeg;base64,SECRET',message:'SECRET'}),{})
 assert.deepEqual(safeMapArtProviderError({param:'prompt',message:'Maximum image dimension is 8192 pixels.'}),{param:'prompt'})
})

test('provider error reads stop at their byte budget and do not retain oversized or malformed bodies',async()=>{
 let cancelled=false,pulls=0
 const stream=new ReadableStream({pull(controller){pulls++;controller.enqueue(new TextEncoder().encode('x'.repeat(17000)))},cancel(){cancelled=true}})
 assert.deepEqual(await readMapArtProviderError(new Response(stream,{status:400,headers:{'x-request-id':'req_bounded'}})),{requestId:'req_bounded'})
 assert.ok(cancelled);assert.ok(pulls<=2)
 assert.deepEqual(await readMapArtProviderError(new Response('not json',{status:400})),{})
 assert.deepEqual(await readMapArtProviderError(new Response(null,{status:400})),{})
})
