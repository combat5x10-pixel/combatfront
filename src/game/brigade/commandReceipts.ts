import type {BrigadeState} from './model'
export interface BrigadeCommandReceipt {id:number;requestId:string;accepted:boolean;reason?:string;tick:number}
type StateWithReceipts=BrigadeState&{networkReceipts?:BrigadeCommandReceipt[]}
export function brigadeCommandReceipts(state:BrigadeState|null):BrigadeCommandReceipt[]{return (state as StateWithReceipts|null)?.networkReceipts??[]}
export function recordBrigadeCommandReceipt(state:BrigadeState,receipt:BrigadeCommandReceipt):void {
 const target=state as StateWithReceipts
 target.networkReceipts=[...(target.networkReceipts??[]).filter(r=>r.id!==receipt.id),receipt].slice(-128)
}
