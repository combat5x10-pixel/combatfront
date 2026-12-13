// Executable tactical library. Re-evaluate legality and threat on every use;
// never replay old coordinates or treat a successful chat as a learned tactic.
export const STAFF_TACTICS_REVISION=1;
// Network reviews are asynchronous. Leave room for the observed ~7 s provider
// response plus transit/DB work; these deadlines never delay the local bot clock.
export const STAFF_SELECTOR_TIMEOUT_MS=12000;
export const STAFF_REQUEST_TIMEOUT_MS=16000;
export function validStaffCandidate(c){return c&&['hold','probe','attack','support'].includes(c.posture)&&Number.isInteger(c.axis)&&c.axis>=0&&c.axis<10&&Number.isInteger(c.depth)&&c.depth>=4&&c.depth<=18&&Number.isFinite(c.score);}
export function staffTacticPlan(situation,preferred={}){
 const sectors=situation.sectors.map(s=>({...s,candidates:(s.candidates??[]).filter(validStaffCandidate).slice(0,6)}));
 const ranks=sectors.map(s=>({s,best:s.candidates.filter(c=>s.danger<=5||['hold','support'].includes(c.posture)).sort((a,b)=>b.score-a.score)[0]??s.candidates[0]}));
 const attacking=ranks.filter(r=>r.best?.posture==='attack').sort((a,b)=>b.best.score-a.best.score);
 const mainEffort=attacking[0]?.s.district??ranks.find(r=>r.best)?.s.district??sectors[0].district;
 const plans=[];let ambiguous=false;
 for(const {s,best} of ranks){
  if(!best)continue;
  let options=s.candidates.filter(c=>s.danger<=5||['hold','support'].includes(c.posture));
  if(!options.length)options=[best];
  // One main attack; other districts cover, reconnoitre or support it.
  if(s.district!==mainEffort&&options.some(c=>c.posture!=='attack'))options=options.filter(c=>c.posture!=='attack');
  options.sort((a,b)=>b.score-a.score);
  const old=preferred[s.district];
  const reused=options.find(c=>old&&c.posture===old.posture&&c.axis===old.axis&&c.depth===old.depth&&c.score>=options[0].score-3);
  const chosen=reused??options[0];
  ambiguous ||= options.length>1&&options[0].score-options[1].score<8;
  plans.push({district:s.district,posture:chosen.posture,axis:chosen.axis,depth:chosen.depth,reason:s.danger>5?'Перехват наблюдаемого прорыва':reused?'Продолжение проверенного по текущей обстановке плана':chosen.posture==='attack'?'Сосредоточение на главном направлении':'Прикрытие и разведка соседнего направления'});
 }
 return {mainEffort,plans,observedAt:situation.seconds,ambiguous,libraryRevision:STAFF_TACTICS_REVISION};
}
