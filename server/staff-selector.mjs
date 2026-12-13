import {aiReserve,aiSettle} from './ai-router.mjs';
import {aiMemory} from './ai-context.mjs';
import {staffTacticPlan,validStaffCandidate,STAFF_SELECTOR_TIMEOUT_MS} from '../shared/staff-tactics.mjs';
// Fixed, published model price. No free-text generation or unbounded retry chain.
const jevPrice=.042;
let jevUnavailableUntil=0;
export async function selectStaffPlan({env,fetcher=fetch,situation,memory,now=Date.now()}){
 const local=staffTacticPlan(situation),configured=!!env.TYPESAFE_API_KEY;
 const fallback=reason=>({...local,plans:[],ai:{model:null,tier:'local',estimatedUsd:0,configured,reason}});
 if(!configured||!local.ambiguous||now<jevUnavailableUntil)return fallback(!configured?'selector-unconfigured':!local.ambiguous?'known-tactic':'selector-cooldown');
 const sectors=situation.sectors.map(s=>({...s,candidates:(s.candidates??[]).filter(validStaffCandidate).slice(0,6)}));
 const options={};for(const s of sectors)if(s.candidates.length)options['district_'+s.district]=s.candidates;
 if(!Object.keys(options).length)return fallback('no-candidates');
 const questions=Object.fromEntries(Object.entries(options).map(([key,list])=>[key,{type:'choice',instructions:`Choose a feasible fictional game plan for ${key}. Obey explicit orders. Protect artillery from visible breakthroughs; otherwise coordinate with mainEffort=${local.mainEffort}. Choose from engine-scored legal candidates; score, route cost and counts were calculated by the engine. No hidden enemy information is available.`,criteria:Object.fromEntries(list.map((c,i)=>['p'+i,JSON.stringify(c)]))}]));
 const state={...situation,sectors:sectors.map(({candidates,...s})=>s),memory:aiMemory(memory,{maxBytes:6000})};
 const body=JSON.stringify({model:'jev-1.13.0',state,questions}),inputBound=new TextEncoder().encode(body).length+1024;
 if(inputBound>48000)return fallback('selector-context-bound');
 const day=Math.floor(now/86400000),reserved=Math.ceil(inputBound*jevPrice);let spent=reserved,usage={},start=Date.now();
 let reservation;
 try{reservation=await aiReserve(env,day,reserved)}catch{return fallback('budget')}
 if(reservation?.acquired===false)return fallback('budget');
 try{
  const response=await fetcher('https://api.typesafe.ai/v1/systemone',{method:'POST',headers:{authorization:`Bearer ${env.TYPESAFE_API_KEY}`,'content-type':'application/json'},body,signal:AbortSignal.timeout(STAFF_SELECTOR_TIMEOUT_MS)});
  if(!response.ok){spent=0;throw new Error('provider-status')}
  const data=await response.json();usage=data.usage??{};
  if(Number.isFinite(usage.input_tokens))spent=Math.ceil(usage.input_tokens*jevPrice);
  const plans=[];let uncertain=0;
  for(const [key,list] of Object.entries(options)){
   const answer=data.answers?.[key];
   if(answer?.type!=='choice'||!/^p[0-5]$/.test(answer.choice)||!Number.isFinite(answer.confidence)||answer.confidence<0||answer.confidence>1)throw new Error('invalid-choice');
   const candidate=list[Number(answer.choice.slice(1))];if(!candidate)throw new Error('invalid-choice');
   // Ambiguous legal alternatives are not a transport failure. Keep local
   // commands for this district without disabling other districts or channels.
   if(answer.confidence<.5){uncertain++;continue;}
   const district=Number(key.slice(9)),sector=sectors.find(s=>s.district===district);
   if(sector.danger>5&&!['hold','support'].includes(candidate.posture)||district!==local.mainEffort&&candidate.posture==='attack'){
    plans.push(local.plans.find(p=>p.district===district));continue;
   }
   plans.push({district,posture:candidate.posture,axis:candidate.axis,depth:candidate.depth,reason:'Выбор Jev среди маршрутов, проверенных движком'});
  }
  const ai={model:'jev-1.13.0',tier:'selector',configured:true,estimatedUsd:spent/1e6,latencyMs:Date.now()-start,inputTokens:usage.input_tokens??null,uncertainDistricts:uncertain,reason:uncertain?'selector-uncertain':'selector-selected'};
  console.info(JSON.stringify({event:'game_ai',task:'selector',...ai}));
  return {...local,plans:plans.filter(Boolean),ai};
 }catch{
  jevUnavailableUntil=now+60000;
  return {...fallback('selector-unavailable'),ai:{...fallback('').ai,reason:'selector-unavailable',estimatedUsd:spent/1e6}};
 }finally{await aiSettle(env,day,reserved,spent,usage,reservation)}
}
