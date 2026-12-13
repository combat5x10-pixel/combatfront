// Explicit local-only display fixture. No live account, model or battle writes.
if(!['terminal.local','127.0.0.1','localhost'].includes(location.hostname))throw Error('Local QA only')
export async function brigadeApi<T>(path:string,body?:unknown):Promise<T>{
  if(body===undefined&&path.startsWith('tactics?'))return {plans:[],history:[],next:null,pending:[]} as T
  if(body===undefined&&path.startsWith('development'))return {items:[],next:null} as T
  throw Error('This operation is unavailable in the local display fixture')
}
