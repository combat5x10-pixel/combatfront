export interface Operation {
 id:string;intent:string;issuedAt:number;sourceReportId?:string|null;
 rows:number[];columns:number[];cells:Array<{col:number;row:number}>;
 coveragePercent:number;coverageBasis:'all'|'passable';squadMin:number;squadMax:number;
 advanceAfter:'never'|'deployment'|'first-wave';attackPercent:number;
 artillery:'observed'|'enemy-base'|'hold';target:{col:number;row:number}|null;experimental:boolean;
}
export const DEFAULT_DECISION_MS:number;
export function operationTemplate():Omit<Operation,'id'|'intent'|'issuedAt'>;
export function validOperation(p:unknown):boolean;
export function validOperations(p:unknown):boolean;
export function validDecisionMs(p:unknown):boolean;
export function operationCells(p:Operation):Array<{col:number;row:number}>;
export function operationSummary(p:Operation):string;
export function explicitlyDiscussionOnly(text:string):boolean;
export function directOperationOrders(text:string,thread:string,profile:unknown):any[];
