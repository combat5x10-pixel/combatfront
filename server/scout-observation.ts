import type {TacticalPlan,TacticalEvent,TacticalBranch} from '../src/game/tactics/domain'
import {developmentReportSource} from './development-registry'
import {tacticalContentHash} from '../src/game/tactics/fingerprint'

type RecordedMarch={seconds:number;from:[number,number];to:[number,number];percent:number}

/** Store the opening slice only. Visual orders include real fallback movements
 * that are intentionally absent from a tactic's branch journal. */
export function rememberOpeningMarches(work:any,orders:any[]){
 if(work.evidence?.source!=='championship')return
 for(const order of orders){
  if(order.type!=='deploy'||!['blue','red'].includes(order.side)||!Number.isFinite(order.seconds)||order.seconds<0||order.seconds>18||!Number.isFinite(order.percent))continue
  if(![order.from,order.to].every(point=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)))continue
  const bySide=work.openingMarches??={},list:RecordedMarch[]=bySide[order.side]??=[]
  if(list.length<180)list.push({seconds:order.seconds,from:order.from,to:order.to,percent:order.percent})
 }
}

export function scoutObservationProposal(plan:TacticalPlan,trace:any,work:any,matchId:string){
 const mapId=work.evidence?.mapId
 if(plan.commander.startsWith('brigadier')||!['blue','red'].includes(trace?.side)||!mapId||mapId==='any'||plan.mapId!=='any'&&plan.mapId!==mapId||work.frames<2||work.gaps||work.recovered||trace?.planId!==plan.id||trace.version!==plan.version||!Array.isArray(trace.events))return
 const events: TacticalEvent[]=trace.events.filter((e:TacticalEvent)=>e.planId===plan.id&&e.version===plan.version&&e.commander===plan.commander)
 const depth=(row:number)=>trace.side==='blue'?19-row:row
 const evidence=work.evidence,recorded:RecordedMarch[]=work.openingMarches?.[trace.side]??[]
 const sourceIdentity=evidence?.result?.fixture?.[trace.side]
 const ordered=events.filter(e=>e.status==='ordered'&&(e.action as any)?.type==='deploy')
 const moves:RecordedMarch[]=recorded.length?recorded:ordered.map(e=>{const p=(e.action as any).payload;return {seconds:e.seconds,from:[p.fromX,p.fromY],to:[p.toX,p.toY],percent:p.percentage}})
 for(let i=0;i<moves.length;i++){
  const first=moves[i]
  if(first.seconds>15||!first.from.every(Number.isInteger)||!first.to.every(Number.isFinite))continue
  const inTrace=ordered.find(e=>{const p=(e.action as any).payload;return Math.abs(e.seconds-first.seconds)<.011&&p.fromX===first.from[0]&&p.fromY===first.from[1]&&p.toX===first.to[0]&&p.toY===first.to[1]})
  let branch:TacticalBranch|undefined
  if(inTrace)branch=plan.branches.find(b=>b.id===inTrace.branch&&b.action==='scout')
  // With a truncated journal, the saved fixture attributes real orders to this
  // side. Geometry suggests an experiment but cannot establish who chose the
  // branch. Preserve that distinction in the source receipt.
  else if(recorded.length&&sourceIdentity===plan.commander)branch=plan.branches.find(b=>b.when==='opening'&&b.action==='scout'&&first.seconds>=b.after&&first.seconds<=b.threshold&&first.percent===b.percent&&depth(first.to[1])===b.depth&&Math.abs(first.to[0]-b.axis)<=(b.fallback==='alternate'?1:0))
  if(!branch||branch.observeSeconds)continue
  for(let j=i+1;j<moves.length;j++){
   const next=moves[j]
   if(next.seconds-first.seconds>3||next.seconds<first.seconds)break
   if(first.from[0]!==next.from[0]||first.from[1]!==next.from[1]||depth(next.to[1])-depth(first.to[1])<2)continue
   if(events.some(e=>e.status==='reached'&&e.branch===branch.id&&e.seconds>=first.seconds&&e.seconds<=next.seconds))continue
   const proposal=structuredClone(plan);proposal.mapId=mapId
   proposal.name='Ожидание разведгруппы · '+plan.name.slice(0,90)
   proposal.intent='После разведывательного приказа дождаться подхода группы или обнаружения противника, до 12 секунд. Прямой приказ и защита имеют приоритет.'
   proposal.branches.find(b=>b.id===branch.id)!.observeSeconds=12
   const requestId='review-scout-'+tacticalContentHash([plan.id,plan.version,mapId,proposal.branches,proposal.settings]).slice(0,40)
   const evidenceIds=[first,next].map(m=>`order:${matchId}:${plan.commander}:${m.seconds}:${m.from.join(',')}:${m.to.join(',')}`)
   const attribution=inTrace?'Ветвь первого приказа подтверждена журналом решений.':'В записи сохранены сторона, время и маршрут. Принадлежность первого приказа ветви разведки не установлена.'
   return {plan:proposal,requestId,commander:plan.commander,mode:plan.mode,expected:plan.mapId==='any'?1:plan.version,...(plan.mapId==='any'?{inheritedBase:{id:plan.id,version:plan.version}}:{}),reportId:matchId,evidence:{matchId,...(developmentReportSource(evidence?.source)?{reportSource:developmentReportSource(evidence?.source)}:{}),replayRef:evidence?.visual?.ref??null,evidenceIds,attribution}}
  }
 }
 return undefined
}

export interface OpeningReceipt { commander:string;candidate:string;status:string;reason?:string;evidence?:string[];attribution?:string }
export interface OpeningReview { status:string;receipts?:OpeningReceipt[];reason?:string;attempts?:number;retryAt?:number }
function pendingOpeningReceipt(receipt:OpeningReceipt){return ['deferred','schema_unavailable'].includes(receipt.status)}

/** Content-derived request IDs also cover a lost acknowledgement after submission. */
export async function reviewChampionshipOpening(db:any,uid:string,source:any,progress:any,orders:any[],now:number,previous?:OpeningReview):Promise<OpeningReview>{
 if(!source.complete||progress.first!==0||progress.gaps||!source.openingPolicies||!orders.length){
  if(previous)return {...previous,status:'deferred',reason:'Сохранённое начало боя не содержит всех данных для повторного разбора.'}
  return {status:'insufficient_opening'}
 }
 const {readTacticalPlans}=await import('./tactics'),{submitTacticalCandidate}=await import('./tactical-candidates')
 const plans=await readTacticalPlans(db,uid),receipts:OpeningReceipt[]=[]
 const work:any={frames:progress.frames,evidence:{source:'championship',mapId:source.mapId,visual:{ref:source.ref},result:{fixture:{blue:source.blue,red:source.red}}}}
 rememberOpeningMarches(work,orders)
 for(const side of ['blue','red']){
  const commander=source[side],trace=source.openingPolicies[side]
  if(!trace)continue
  const prior=previous?.receipts?.find(r=>r.commander===commander)
  if(prior&&!pendingOpeningReceipt(prior)){receipts.push(prior);continue}
  const active=plans.filter(p=>p.commander===commander&&p.mode==='battalion'),plan=active.find(p=>p.mapId===source.mapId)??active.find(p=>p.mapId==='any')
  const offer=plan&&scoutObservationProposal(plan,trace,work,source.id)
  if(!offer){
   if(prior)receipts.push({...prior,status:'superseded',reason:'Сохранённые приказы больше не соответствуют действующей схеме командира.'})
   continue
  }
  try{
   const receipt=await submitTacticalCandidate(db,uid,offer,now,offer.evidence)
   receipts.push({commander,candidate:offer.requestId,status:receipt.status,evidence:offer.evidence.evidenceIds,attribution:offer.evidence.attribution})
  }catch(error){
   const code=(error as any)?.status
   receipts.push({commander,candidate:offer.requestId,status:[400,403,404].includes(code)?'rejected':'deferred',reason:String((error as Error).message).slice(0,160),evidence:offer.evidence.evidenceIds,attribution:offer.evidence.attribution})
  }
 }
 return {status:receipts.some(pendingOpeningReceipt)?'deferred':receipts.length?'reviewed':'no_matching_sequence',receipts}
}
