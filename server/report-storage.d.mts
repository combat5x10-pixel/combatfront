export function encodeStoredReport(report: any): Promise<string>
export function decodeStoredReport(value: string | object): Promise<any>
export function mergeReportEvidence(previous: any, incoming: any, preserveFinishedAt?: boolean): any
export function saveStoredReport(db: any, uid: string, report: any, kind: 'staff' | 'enemy', now?: number): Promise<{report:any;notes:any[]}>
