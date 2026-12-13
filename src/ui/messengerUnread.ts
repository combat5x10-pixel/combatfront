import {onAuthStateChanged} from 'firebase/auth'
import {auth} from '../firebase/config'
import {brigadeApi} from '../game/brigade/network'
import {INBOX_ACTIVITY,readInboxReceipts,mergeInboxReceipts,type InboxReceipt,type InboxReceipts,type InstitutionInboxEntry} from './inboxState'

export const INBOX_COUNTS='combat:inbox-counts'
interface Count {unread:number;latest?:InboxReceipt}
let entries:InstitutionInboxEntry[]=[]
export const messengerInboxEntries=()=>owner===auth.currentUser?.uid?entries:[]
let owner:string|undefined,counts:Record<string,Count>={},loading=false,queued=false,scene:string|null=null,installed=false
export function messengerUnread(thread?:string):number {
 if(owner!==auth.currentUser?.uid)return 0
 return Object.entries(counts).reduce((n,[key,value])=>n+(!thread||key===thread||thread==='enemy:'&&key.startsWith(thread)?value.unread:0),0)
}
/** The single Academy contact, including unread replies in retired archives. */
export const institutionUnread=():number=>['academy','staff','service'].reduce((n,key)=>n+messengerUnread(key),0)
let digestVisit='',deliveredVisit=''
let syncedOwner='',syncedReceipts=''
const publish=()=>window.dispatchEvent(new CustomEvent(INBOX_COUNTS))
const eligible=()=>!!auth.currentUser&&!document.hidden&&navigator.onLine!==false&&!['game','brigade','replay','end','waiting'].includes(scene??'')&&scene!==null
export async function refreshMessengerUnread():Promise<void>{
 if(!eligible())return
 if(loading){queued=true;return}
 const requestedOwner=auth.currentUser!.uid
 if(owner!==requestedOwner){owner=requestedOwner;counts={};entries=[];publish()}
 const visit=scene==='lobby'?(digestVisit||=crypto.randomUUID()):''
 loading=true
 try{
  // Local receipts are the durable offline outbox. Only an acknowledged POST
  // clears its in-memory dirty marker; reads from another device merge by max.
  try{
   const local=readInboxReceipts(requestedOwner)
   const serialized=JSON.stringify(local)
   if(Object.keys(local).length && (syncedOwner!==requestedOwner || syncedReceipts!==serialized)){
    const saved=await brigadeApi<{receipts:InboxReceipts}>('chat-archive?readReceipts=1',{receipts:local})
    if(requestedOwner!==auth.currentUser?.uid)return
    mergeInboxReceipts(requestedOwner,saved.receipts)
    syncedOwner=requestedOwner;syncedReceipts=serialized
   }
  }catch{/* Keep local read positions and retry on the next bounded refresh. */}
  if(requestedOwner!==auth.currentUser?.uid)return
  const receipts=JSON.stringify(readInboxReceipts(requestedOwner)),query=new URLSearchParams({inbox:'1',receipts})
  const [ordinary,institutions]=await Promise.allSettled([
   brigadeApi<{receipts?:InboxReceipts;threads:Array<{thread:string;unread:number;lastAt:number;lastId:string}>}>('chat-archive?'+query),
   brigadeApi<{threads:Array<InstitutionInboxEntry&{unread:number;lastUnread?:InboxReceipt;archive?:Array<{institution:string;unread:number;lastUnread?:InboxReceipt}>}>}>('academy?'+query+(visit&&visit!==deliveredVisit?'&digestVisit='+visit:'')),
  ])
  if(requestedOwner!==auth.currentUser?.uid)return
  if(receipts!==JSON.stringify(readInboxReceipts(requestedOwner))){queued=true;return}
  if(ordinary.status==='fulfilled'){
   if(ordinary.value.receipts)mergeInboxReceipts(requestedOwner,ordinary.value.receipts)
   for(const key of Object.keys(counts))if(key.includes(':'))delete counts[key]
   for(const t of ordinary.value.threads)counts[t.thread]={unread:t.unread,latest:{at:t.lastAt,id:t.lastId}}
  }
  if(institutions.status==='fulfilled'){entries=institutions.value.threads;if(visit)deliveredVisit=visit}
  if(institutions.status==='fulfilled'){
   // The Academy counter includes unread replies kept in retired institution
   // archives; each archive keeps its own read position until it is opened.
   for(const key of ['staff','service'])delete counts[key]
   for(const t of institutions.value.threads){
    const archived=t.archive??[]
    counts[t.institution]={unread:Math.max(0,t.unread-archived.reduce((sum,item)=>sum+item.unread,0)),latest:t.lastUnread}
    for(const item of archived)counts[item.institution]={unread:item.unread,latest:item.lastUnread}
   }
  }
  publish()
 }finally{loading=false;if(queued){queued=false;void refreshMessengerUnread()}}
}
export function installMessengerUnread():void {
 if(installed)return;installed=true
 onAuthStateChanged(auth,user=>{if(owner!==user?.uid){owner=user?.uid;counts={};entries=[];digestVisit='';deliveredVisit='';publish()}void refreshMessengerUnread()})
 window.addEventListener('combat:scene-changed',event=>{scene=(event as CustomEvent).detail.scene;void refreshMessengerUnread()})
 window.addEventListener(INBOX_ACTIVITY,event=>{
  const detail=(event as CustomEvent).detail;if(detail?.owner!==owner)return
  const item=counts[detail.thread??detail.institution],read=detail.read
  if(item?.latest&&read&&(read.at>item.latest.at||read.at===item.latest.at&&read.id>=item.latest.id)){item.unread=0;publish()}
  void refreshMessengerUnread()
 })
 window.addEventListener('storage',event=>{if(event.key===`combat-inbox-read:${owner}`)void refreshMessengerUnread()})
 window.addEventListener('online',()=>void refreshMessengerUnread())
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)digestVisit='';void refreshMessengerUnread()})
 window.setInterval(()=>void refreshMessengerUnread(),30000)
}
