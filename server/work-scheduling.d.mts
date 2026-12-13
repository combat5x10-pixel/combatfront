export function claimBackgroundWork(db:any,uid:string,now:number,env?:any):Promise<{enabled:boolean;token:string|null;limit:number}>
export function releaseBackgroundWork(db:any,uid:string,token:any):Promise<any>
export function readBackgroundWorkStatus(db:any,uid:string,now:number):Promise<any>
