import type {AcademyState} from '../src/game/academy/domain'
export function readAcademyWorkState(db:any,uid:string):Promise<AcademyState>
export function readAcademyState(db:any,uid:string):Promise<AcademyState>
export function readAcademyOperationalFields(db:any,uid:string,fields?:string[]):Promise<any>
export function readAcademySchedulerFields(db:any,uid:string):Promise<any>
export function readAcademyReadinessFields(db:any,uid:string):Promise<any>
