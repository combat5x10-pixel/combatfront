import type {VisualFrame,VisualOutcome,VisualUnit} from './visual-trace'

/** Interpolate samples, never run the simulation or invent missing entities.
 * Recorded traversed corners prevent a column cutting across blocked terrain.
 * Legacy diagonal gaps stay stepped because their route is unknown. */
export function sampleVisualFrames(frames:VisualFrame[],at:number):VisualFrame|undefined{
 if(!frames.length)return undefined
 let lo=0,hi=frames.length-1
 while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(frames[mid].seconds<=at)lo=mid;else hi=mid-1}
 const a=frames[lo],b=frames[lo+1];if(!b||at<=a.seconds)return a
 const f=Math.min(1,(at-a.seconds)/(b.seconds-a.seconds)),next=new Map(b.units.map(u=>[u[0],u]))
 const units=a.units.map((u):VisualUnit=>{
  const v=next.get(u[0]);if(!v||u[1]!==v[1]||u[2]!==v[2]||u[5]<=0||v[5]<=0)return u
  const corners=b.paths?.[u[0]]?.slice(a.paths?.[u[0]]?.length??0)
  if(!corners&&u[3]!==v[3]&&u[4]!==v[4])return u
  const pts:Array<[number,number]>=[[u[3],u[4]],...(corners??[]),[v[3],v[4]]]
  const lengths=pts.slice(1).map((p,i)=>Math.hypot(p[0]-pts[i][0],p[1]-pts[i][1]));let left=lengths.reduce((n,l)=>n+l,0)*f
  for(let i=0;i<lengths.length;i++){if(left<=lengths[i]&&lengths[i]>0){const t=left/lengths[i];return [...u.slice(0,3),pts[i][0]+(pts[i+1][0]-pts[i][0])*t,pts[i][1]+(pts[i+1][1]-pts[i][1])*t,u[5]] as VisualUnit}left-=lengths[i]}
  return u
 })
 const shells=a.shells?.map(s=>{const t=b.shells?.find(t=>t.id===s.id);return t?{...s,x:s.x+(t.x-s.x)*f,y:s.y+(t.y-s.y)*f}:s})
 return {...a,seconds:at,units,shells}
}
export function visualOutcomeText(outcome:VisualOutcome):string{
 const winner=outcome.winner==='draw'?'Ничья':`Победа ${outcome.winner==='blue'?'синих':'красных'}`
 const reason=outcome.reason==='exhausted'?'у обеих сторон исчерпаны наземные силы и пополнения; артиллерия сохранена':outcome.reason==='captured'?'орудие захвачено наземной группой в зоне контакта':outcome.reason==='destroyed'?'орудие уничтожено попаданием снаряда':outcome.reason==='simultaneous'?'обе стороны одновременно потеряли орудия':'бой завершён'
 return `${winner}: ${reason}.`
}
