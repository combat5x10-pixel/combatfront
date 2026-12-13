export function measureNetworkRequest<T>(env:any,run:(env:any)=>Promise<T>,clock?:()=>number):Promise<T>
