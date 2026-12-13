import type {StaffReport} from '../game/brigade/reports'

export interface ChatReportSnapshot {session?:string;reportId?:string|null;report:StaffReport|null;explicit:boolean}
interface ReportMessage {role?:string;reportId?:string|null;report?:StaffReport|null;incomplete?:boolean;system?:boolean}
interface RestoreOptions {reportId?:string|null;expected?:ChatReportSnapshot;force?:boolean;ignoreLocalClear?:boolean}

/** Report selection is part of one conversation, not a global messenger mode.
 * Stable snapshots protect manual selection from delayed archive responses. */
export class ChatReportContexts {
 private contexts=new Map<string,ChatReportSnapshot>()
 constructor(private owner?:string,private storage?:Pick<Storage,'getItem'|'setItem'|'removeItem'>){}
 private persistence(){return this.storage??(typeof localStorage==='undefined'?undefined:localStorage)}
 private clearKey(thread:string,session?:string){return this.owner&&session?`combat_chat_report_clear:${encodeURIComponent(this.owner)}:${encodeURIComponent(thread)}:${encodeURIComponent(session)}`:undefined}
 private persist(thread:string,selection:ChatReportSnapshot){const key=this.clearKey(thread,selection.session);if(!key)return;try{if(selection.reportId===null)this.persistence()?.setItem(key,'1');else this.persistence()?.removeItem(key)}catch{/* Server confirmation still persists with the next message. */}}
 private wasCleared(thread:string,session:string){const key=this.clearKey(thread,session);if(!key)return false;try{return this.persistence()?.getItem(key)==='1'}catch{return false}}
 get(thread:string):ChatReportSnapshot {
  let current=this.contexts.get(thread)
  if(!current){current={report:null,explicit:false};this.contexts.set(thread,current)}
  return current
 }
 select(thread:string,report:StaffReport|null,session=this.get(thread).session):ChatReportSnapshot {
  const next={session,reportId:report?.id??null,report,explicit:true};this.contexts.set(thread,next);this.persist(thread,next);return next
 }
 reset(thread:string,session:string):ChatReportSnapshot{return this.select(thread,null,session)}
 restore(thread:string,session:string,messages:readonly ReportMessage[],options:RestoreOptions={}):ChatReportSnapshot {
  const current=this.get(thread)
  if(options.expected&&current!==options.expected)return current
  if(current.explicit&&!options.force){const next={...current,session};this.contexts.set(thread,next);this.persist(thread,next);return next}
  if(!options.ignoreLocalClear&&this.wasCleared(thread,session))return this.select(thread,null,session)
  let reportId=options.reportId
  if(reportId===undefined)for(const message of messages){
   if(message.system||message.incomplete||message.role==='assistant')continue
   if(message.reportId===null)reportId=null
   else if(message.report?.id)reportId=message.report.id
   else if(typeof message.reportId==='string')reportId=message.reportId
  }
  const report=typeof reportId==='string'?[...messages].reverse().find(m=>m.report?.id===reportId)?.report??null:null
  const next={session,reportId,report,explicit:false};this.contexts.set(thread,next);if(options.ignoreLocalClear)this.persist(thread,next);return next
 }
 async resolve(thread:string,load:(id:string)=>Promise<StaffReport>,expected=this.get(thread)):Promise<ChatReportSnapshot> {
  if(expected.report||typeof expected.reportId!=='string')return expected
  const report=await load(expected.reportId)
  if(report.id!==expected.reportId)throw new Error('Отчёт не соответствует выбранному бою.')
  const next={...expected,report}
  if(this.get(thread)===expected)this.contexts.set(thread,next)
  return next
 }
 commit(thread:string,expected:ChatReportSnapshot,report:StaffReport|null):ChatReportSnapshot {
  if(this.get(thread)!==expected)return this.get(thread)
  const next={session:expected.session,reportId:report?.id??expected.reportId,report,explicit:false};this.contexts.set(thread,next);this.persist(thread,next);return next
 }
}
