// Provider errors may echo the entire prompt, image URL or credentials. Keep
// only bounded identifiers and an allowlisted reason; never persist raw text.
const identifier=(value,max=80)=>typeof value==='string'&&value.length<=max&&/^[a-z0-9_.\[\]-]+$/i.test(value)?value:undefined;
export function safeMapArtProviderError(error,headers=new Headers()) {
  const code=identifier(error?.code),type=identifier(error?.type),param=identifier(error?.param);
  const requestId=identifier(headers.get('x-request-id'),160);
  const message=typeof error?.message==='string'?error.message.slice(0,12000):'';
  const promptContext=param==='prompt'||/(?:prompt|input text)/i.test(message);
  const lengthFailure=/too long|maximum.{0,30}(?:length|characters)|max(?:imum)? length|at most.{0,20}characters|(?:exceed|longer than).{0,60}(?:length|characters|limit)|(?:length|characters).{0,60}(?:exceed|limit|maximum)/i.test(message);
  const result={...(code&&{code}),...(type&&{type}),...(param&&{param}),...(requestId&&{requestId})};
  if(promptContext&&lengthFailure){
    result.reason='prompt_too_long';
    const limit=message.match(/(?:maximum|max(?:imum)?(?: allowed)?(?: length)?|limit|at most)[^0-9]{0,40}([0-9]{1,8})(?![0-9])/i);
    if(limit&&Number(limit[1])>0&&Number(limit[1])<=10000000)result.promptLimit=Number(limit[1]);
  }
  return result;
}

export async function readMapArtProviderError(response) {
  const reader=response.body?.getReader();
  if(!reader)return safeMapArtProviderError(null,response.headers);
  const decoder=new TextDecoder();
  let size=0,text='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)return safeMapArtProviderError(JSON.parse(text+decoder.decode())?.error,response.headers);
      size+=value.length;
      if(size>16384)return safeMapArtProviderError(null,response.headers);
      text+=decoder.decode(value,{stream:true});
    }
  }catch{return safeMapArtProviderError(null,response.headers);}
  finally{await reader.cancel().catch(()=>{});}
}

export function mapArtProviderErrorMetadata(error) {
  return {
    ...(error.code&&{providerCode:error.code}),
    ...(error.type&&{providerErrorType:error.type}),
    ...(error.param&&{providerParam:error.param}),
    ...(error.requestId&&{providerRequestId:error.requestId}),
    ...(error.reason==='prompt_too_long'&&{providerReason:error.reason}),
    ...(Number.isSafeInteger(error.promptLimit)&&error.promptLimit>0&&{providerPromptLimit:String(error.promptLimit)}),
  };
}
