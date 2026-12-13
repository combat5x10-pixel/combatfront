export type InboxReceipt={at:number;id:string}
export function inboxReceipts(url:URL):Record<string,InboxReceipt>
export function readSyncedInboxReceipts(db:any,uid:string,local?:Record<string,InboxReceipt>):Promise<Record<string,InboxReceipt>>
