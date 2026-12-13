export const BACKGROUND_WORK_LEASE_MS:number
export const BACKGROUND_WORK_WAITING_MS:number
export const BATTLE_WORK_KIND:string
export function configuredBackgroundLimit(env?:any):number
export function claimBackgroundWork(db:any,uid:string,now:number,env?:any,kind?:string):Promise<{enabled:boolean;token:string|null;limit:number}>
export function releaseBackgroundWork(db:any,uid:string,token:any,kind?:string):Promise<any>
export function readBackgroundWorkStatus(db:any,uid:string,now:number):Promise<any>
