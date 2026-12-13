export function registerAcademyArchiveStorage(db:any,bucket:any):void
export function recoverAcademyStorage(db:any,uid:string,bucket:any,now:number,options?:{limit?:number}):Promise<any>
export function isAcademyStorageCapacityError(error:unknown):boolean
export function writeWithAcademyStorageRecovery<T>(db:any,uid:string,write:()=>Promise<T>):Promise<T>
