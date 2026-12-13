import {ACTIONS,CONDITIONS,CONDITIONAL_FIELDS,SEARCH_CONDITIONS,validateTactic,learnedTacticalPlan,LEARNED_PLAN_PREFIX,type ConditionalField,type SearchCondition,type TacticalBranch,type TacticalPlan} from '../tactics/domain'
import {ENEMY_FIELDS,type EnemyTuning} from '../../core/enemy-ai'
import {deterministicHash} from '../../core/deterministic'
import {curriculumSkill,legacyLesson} from './curriculum'
import type {CommanderId,LessonKind} from './domain'

/** Which condition and action a skill direction naturally needs. Only the four
 * search conditions are used until a confirmed gain widens the space. */
const DIRECTION:Record<number,{when:SearchCondition;action:keyof typeof ACTIONS;fields:ConditionalField[]}>={
 1:{when:'no_contact',action:'scout',fields:['recon','caution']},
 2:{when:'no_contact',action:'scout',fields:['recon','aggression']},
 3:{when:'no_contact',action:'scout',fields:['recon','caution']},
 4:{when:'advantage',action:'press',fields:['concentration','reservePercent']},
 5:{when:'advantage',action:'press',fields:['aggression','concentration']},
 6:{when:'pressure',action:'defend',fields:['reservePercent','caution']},
 7:{when:'pressure',action:'defend',fields:['artillery','caution']},
 8:{when:'rear',action:'defend',fields:['caution','reservePercent']},
 9:{when:'pressure',action:'regroup',fields:['caution','aggression']},
 10:{when:'pressure',action:'defend',fields:['reservePercent','concentration']},
 11:{when:'rear',action:'defend',fields:['reservePercent','caution']},
 12:{when:'advantage',action:'press',fields:['aggression','reservePercent']},
 13:{when:'pressure',action:'flank',fields:['aggression','caution']},
 14:{when:'advantage',action:'press',fields:['aggression','concentration']},
}
const LEGACY:Record<'rear'|'flank'|'concentration'|'recon',number>={rear:8,flank:6,concentration:4,recon:1}
export function skillCondition(kind:LessonKind){return DIRECTION[curriculumSkill(kind)?.direction??LEGACY[legacyLesson(kind)]]}
const STEP:Record<ConditionalField,number>={aggression:15,caution:15,reservePercent:10,concentration:20,recon:20,artillery:20}
const THRESHOLD:Record<SearchCondition,number>={rear:30,no_contact:30,pressure:90,advantage:120}
const clampField=(field:ConditionalField,value:number)=>Math.round(Math.max(ENEMY_FIELDS[field].min,Math.min(ENEMY_FIELDS[field].max,value)))
/** The battalion plan a learned branch extends: the current learned plan, else
 * the assigned any-map plan, else the first assigned battalion plan. */
function sourcePlan(plans:readonly TacticalPlan[],commander:CommanderId):TacticalPlan|undefined{
 const own=plans.filter(p=>p.commander===commander&&p.mode==='battalion'&&p.status==='assigned')
 return own.find(p=>learnedTacticalPlan(p)&&p.mapId==='any')??own.find(p=>learnedTacticalPlan(p))??own.find(p=>p.mapId==='any')??own[0]
}
function derived(plan:TacticalPlan,branches:TacticalBranch[]):TacticalPlan{
 const root=learnedTacticalPlan(plan)?plan.basedOn!.slice(LEARNED_PLAN_PREFIX.length).replace(/@\d+$/,''):plan.id
 return validateTactic({...structuredClone(plan),id:root,version:plan.version+1,branches,source:'review',basedOn:`${LEARNED_PLAN_PREFIX}${plan.id}@${plan.version}`,status:'assigned'})
}
/** The candidate keeps every other plan exactly; only the extended plan changes. */
const withPlan=(plans:readonly TacticalPlan[],source:TacticalPlan|undefined,next:TacticalPlan)=>[...plans.filter(p=>p!==source&&!(p.commander===next.commander&&p.mode===next.mode&&p.mapId===next.mapId&&learnedTacticalPlan(p))),next]
/** Two kinds of conditional patch for the same frozen proof: a conditional value
 * in an existing branch, and a new branch whose condition fits the skill
 * (e.g. skill-03, find the enemy gun → no_contact + scout). */
/** Explicit orders win under every condition: a locked field (or locked plans)
 * excludes the conditional kinds for its direction, not only the global value. */
export function conditionalCandidates(kind:LessonKind,base:EnemyTuning,commander:CommanderId,personalKey:string,locked:readonly string[]=[]):Array<{label:string;patch:Partial<EnemyTuning>}>{
 const target=skillCondition(kind);if(!target||locked.includes('tacticalPlans')||target.fields.some(f=>locked.includes(f)))return []
 const plans=base.tacticalPlans??[],plan=sourcePlan(plans,commander),seed=deterministicHash(0xc0d1,personalKey),out:Array<{label:string;patch:Partial<EnemyTuning>}>=[]
 const value=(branch:TacticalBranch|undefined,field:ConditionalField)=>branch?.settings?.[field]??base[field]
 if(plan)for(const branch of plan.branches.filter(b=>(SEARCH_CONDITIONS as readonly string[]).includes(b.when)).sort((a,b)=>Number(b.when===target.when)-Number(a.when===target.when)).slice(0,2)){
  for(let i=0;i<target.fields.length*2;i++){
   const field=target.fields[(i>>1)%target.fields.length],direction=(i+seed)%2?1:-1,next=clampField(field,value(branch,field)+direction*STEP[field])
   if(next===value(branch,field))continue
   const branches=plan.branches.map(b=>b===branch?{...b,settings:{...b.settings,[field]:next}}:b)
   out.push({label:`Условие «${CONDITIONS[branch.when]}»: ${ENEMY_FIELDS[field].label.toLowerCase()} ${direction>0?'выше':'ниже'}`,patch:{tacticalPlans:withPlan(plans,plan,derived(plan,branches))}})
  }
 }
 const id=`academy-${target.when}-${target.action}`
 if(!plan?.branches.some(b=>b.id===id)&&(plan?.branches.length??0)<24){
  const axis=plan?.branches[0]?.axis??(Number(commander.split(':')[1])%2?7:2)
  for(const variant of [0,1,-1]){
   const field=target.fields[0],settings=variant?{[field]:clampField(field,base[field]+variant*STEP[field])}:undefined
   if(variant&&settings![field]===base[field])continue
   const branch:TacticalBranch={id,name:CONDITIONS[target.when],when:target.when,action:target.action,axis,depth:target.action==='scout'?11:target.action==='defend'?4:12,percent:target.action==='scout'?20:40,threshold:THRESHOLD[target.when],after:0,cooldown:8,fallback:'alternate',...(settings?{settings}:{})}
   // A new branch precedes the plan's branch for the same condition, so it is
   // the one the decision clock selects when that condition holds.
   const at=plan?Math.max(0,plan.branches.findIndex(b=>b.when===target.when)):0,branches=plan?[...plan.branches.slice(0,at<0?0:at),branch,...plan.branches.slice(at<0?0:at)]:[branch]
   const next=plan?derived(plan,branches):validateTactic({revision:1,id:`battalion:${commander}:any:learned`,version:1,commander,mode:'battalion',mapId:'any',name:'Выученные условия',intent:'Ветви, найденные поиском Академии и прошедшие полную приёмку.',branches,settings:{},createdAt:0,source:'review',basedOn:`${LEARNED_PLAN_PREFIX}none@0`,status:'assigned'})
   out.push({label:`Новая ветвь «${CONDITIONS[target.when]}» → «${ACTIONS[target.action]}»${settings?`, ${ENEMY_FIELDS[field].label.toLowerCase()} ${variant>0?'выше':'ниже'}`:''}`,patch:{tacticalPlans:withPlan(plans,plan,next)}})
  }
 }
 return out
}
export {CONDITIONAL_FIELDS}
