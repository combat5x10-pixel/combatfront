/** Keep transport failures distinguishable from permission and validation errors. */
export function isRecoverableApiError(error:unknown):boolean {
 const status=(error as {status?:number}|null)?.status
 return status===undefined||status===0||status===408||status===429||(typeof status==='number'&&status>=500)
}

export async function fetchApiResponse(path:string,init:RequestInit):Promise<Response>{
 try{return await fetch(path,init)}catch(error){
  if(init.signal?.aborted)throw init.signal.reason
  throw Object.assign(new Error('Не удалось связаться с сервером. Проверьте соединение и повторите попытку.'),{status:0,cause:error})
 }
}

export async function readApiJson<T>(response:Response):Promise<T>{
 let result:unknown
 try{result=await response.json()}catch(error){
  throw Object.assign(new Error('Сервер вернул неполный ответ. Повторите загрузку.'),{status:response.ok?502:response.status,cause:error})
 }
 if(!response.ok){
  const message=result&&typeof result==='object'&&'error' in result&&typeof result.error==='string'?result.error:'Не удалось выполнить запрос. Повторите попытку.'
  const details=result&&typeof result==='object'?result as Record<string,unknown>:{}
  throw Object.assign(new Error(message),{status:response.status,
   ...(typeof details.code==='string'?{code:details.code}:{}),
   ...(typeof details.field==='string'?{field:details.field}:{}),
   ...(typeof details.requestId==='string'?{requestId:details.requestId}:{}),
   ...(typeof details.retryable==='boolean'?{retryable:details.retryable}:{}),
   ...(typeof details.accepted==='boolean'?{accepted:details.accepted}:{}),
  })
 }
 return result as T
}
