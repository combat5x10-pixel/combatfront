import type {AcademyState} from '../src/game/academy/domain'
export const ACADEMY_CHAT_BYTES: number
export const ACADEMY_ACCOUNT_BYTES: number
export interface AcademyArchiveEntry {kind:string;id:string;at:number;payload:Record<string,unknown>}
export interface AcademyHistoryPage {entries:Array<AcademyArchiveEntry & {cursor:string}>;next:string|null}
export function prepareAcademyArchive(state:AcademyState):{state:AcademyState;entries:AcademyArchiveEntry[]}
export function archiveAcademyState(db:any,uid:string,state:AcademyState,now:number,options?:{recoverStorage?:boolean}):Promise<AcademyState>
export function hasAcademyAction(db:any,uid:string,id:string):Promise<boolean>
export function readAcademyHistory(db:any,uid:string,options?:{kind?:string;before?:string;limit?:number;commander?:string}):Promise<AcademyHistoryPage>

export function readAcademyState(db:any,uid:string):Promise<AcademyState|null>
export function hydrateAcademyEntities(db:any,uid:string,state:any):Promise<AcademyState>
export function readAcademyMigrationBackup(db:any,uid:string,state:any):Promise<AcademyState|null>
export function restoreLegacyAcademyState(db:any,uid:string,expectedVersion:number,now:number):Promise<AcademyState>

export function clearLegacyAcademyCompatibility(db:any,uid:string,expectedVersion:number,now:number):Promise<AcademyState>
