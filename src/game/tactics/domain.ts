import {isWorkshopMapId} from '../../core/maps/types'
import presets from '../../core/enemy-presets.json'
import type {EnemyTuning} from '../../core/enemy-ai'

/** Internal drills remain active; the former player lesson screen stays retired. */
export const INTERNAL_LEARNING_ENABLED=true
export const LESSONS_ENABLED=false
export type TacticalMode='battalion'|'brigade'
export type TacticalCommander=`friendly:${number}`|`enemy:${number}`|'brigadier-ai'|'brigadier-friendly'
export const CONDITIONS={opening:'Начало боя',no_contact:'Нет обнаруженного противника',pressure:'Давление по фронту',flank:'Давление на фланг',rear:'Угроза орудию',losses:'Тяжёлые потери',stalled:'Продвижение остановилось',advantage:'Местное превосходство',gun_seen:'Орудие противника обнаружено',exhausted:'Пополнения исчерпаны',always:'Обычное развитие боя'} as const
export const ACTIONS={scout:'Разведать',attack:'Атаковать',flank:'Обойти',defend:'Перехватить',regroup:'Перегруппировать',press:'Продолжить давление'} as const
/** Six fields whose correct value depends on the situation. The remaining
 * eight stay global. Conditional values live in TacticalBranch.settings. */
export const CONDITIONAL_FIELDS=['aggression','caution','reservePercent','concentration','recon','artillery'] as const
export type ConditionalField=typeof CONDITIONAL_FIELDS[number]
/** Conditions opened to automatic search first (default answer to open question 4):
 * угроза орудию → rear, отсутствие контакта → no_contact, давление по фронту →
 * pressure, местное превосходство → advantage. All four are computed from
 * visibility-filtered contacts and own state only (see tacticalSituation). */
export const SEARCH_CONDITIONS=['rear','no_contact','pressure','advantage'] as const
export type SearchCondition=typeof SEARCH_CONDITIONS[number]
export interface TacticalBranch {settings?:Partial<Record<ConditionalField,number>>;counterBattery?:true;observeSeconds?:number;id:string;name:string;when:keyof typeof CONDITIONS;action:keyof typeof ACTIONS;axis:number;depth:number;percent:number;after:number;cooldown:number;threshold:number;fallback:'continue'|'alternate'}
export interface TacticalPlan {verification?:{defenseRules?:0|1|2;candidateId:string;accepted:true;at:number;rulesVersion:string;scope:'battalion'|'brigade_sector'};revision:1;id:string;version:number;commander:TacticalCommander;mode:TacticalMode;mapId:string;name:string;intent:string;branches:TacticalBranch[];settings:Partial<EnemyTuning>;createdAt:number;source:'initial'|'player'|'review';basedOn?:string;status:'experimental'|'assigned'}
export interface TacticalEvent {counterBattery?:import('./counterbattery').InferredBattery;seconds:number;planId:string;version:number;commander:TacticalCommander;branch:string;condition:string;status:'applied'|'ordered'|'reached'|'blocked'|'waiting';reason:string;target?:{x:number;y:number};action?:unknown}
export interface TacticalMemory {side?:'blue'|'red';sector?:number;planId:string;version:number;lastDecision:number;lastProgress:number;progress:number;lastOrders:Record<string,number>;events:TacticalEvent[];dropped:number;pending?:{columnId?:string;branch:string;target:{x:number;y:number};at:number;observeUntil?:number;waitRecorded?:boolean};scoutId?:string}
export function validTacticalCommander(id:unknown):id is TacticalCommander{return typeof id==='string'&&(/^(friendly|enemy):[0-8]$/.test(id)||['brigadier-ai','brigadier-friendly'].includes(id))}
export function defaultTactic(commander:TacticalCommander,mode:TacticalMode,mapId='any',now=0):TacticalPlan {
 const axis=commander.endsWith('ai')?4:(Number(commander.split(':')[1])||0)%2?7:2
 const branch=(id:string,when:TacticalBranch['when'],action:TacticalBranch['action'],depth:number,percent:number,threshold=30):TacticalBranch=>({id,name:CONDITIONS[when],when,action,axis,depth,percent,threshold,after:0,cooldown:8,fallback:'alternate'})
 return {revision:1,id:`${mode}:${commander}:${mapId}:1`,version:1,commander,mode,mapId,name:'Разведка, манёвр и непрерывное давление',intent:'Сначала установить обстановку; при угрозе прикрыть тыл, при остановке сменить подход, развивать обнаруженный успех.',branches:[
 branch('rear','rear','defend',3,55),branch('flank','flank','defend',6,40),branch('losses','losses','regroup',5,40,45),
 branch('gun','gun_seen','attack',18,70),branch('pressure','pressure','flank',9,40,90),branch('opening','opening','scout',7,15,15),
 branch('stalled','stalled','flank',12,55,20),branch('search','no_contact','scout',11,20),branch('exploit','advantage','press',16,65,120),
 branch('finite','exhausted','press',17,65),branch('initiative','always','press',13,50)],settings:{},createdAt:now,source:'initial',status:'assigned'}
}
export function validateTactic(value:any):TacticalPlan {
 const bad=()=>{throw Object.assign(new Error('Проверьте условия, координаты и настройки тактики.'),{status:400})}
 if(!value||value.revision!==1||!validTacticalCommander(value.commander)||!['battalion','brigade'].includes(value.mode)||!isWorkshopMapId(value.mapId)&&!['any','flat-v1','valley-v1','highlands-v1','ravines-v1','mining-v1','floodplain-v1'].includes(value.mapId)||typeof value.name!=='string'||!value.name.trim()||value.name.length>120||typeof value.intent!=='string'||value.intent.length>4000||!Array.isArray(value.branches)||value.branches.length<1||value.branches.length>24)bad()
 if(isWorkshopMapId(value.mapId)&&(value.mode!=='battalion'||value.commander.startsWith('brigadier')))bad()
 const ids=new Set<string>()
 for(const b of value.branches){if(!b||typeof b.id!=='string'||!/^[-\w]{1,50}$/.test(b.id)||ids.has(b.id)||typeof b.name!=='string'||b.name.length>160||!Object.hasOwn(CONDITIONS,b.when)||!Object.hasOwn(ACTIONS,b.action)||!Number.isInteger(b.axis)||b.axis<0||b.axis>9||!Number.isInteger(b.depth)||b.depth<1||b.depth>19||!Number.isFinite(b.percent)||b.percent<1||b.percent>100||!Number.isFinite(b.after)||b.after<0||b.after>3600||!Number.isFinite(b.cooldown)||b.cooldown<1||b.cooldown>120||!Number.isFinite(b.threshold)||b.threshold<1||b.threshold>300||!['continue','alternate'].includes(b.fallback))bad();ids.add(b.id)}
 for(const branch of value.branches){
  // Conditional values: battalion commanders only, six fields, global ranges.
  if(branch.settings!==undefined){
   if(!branch.settings||typeof branch.settings!=='object'||Array.isArray(branch.settings)||value.mode!=='battalion'||value.commander.startsWith('brigadier'))bad()
   for(const [k,v] of Object.entries(branch.settings)){const f=(presets.fields as any)[k];if(!(CONDITIONAL_FIELDS as readonly string[]).includes(k)||!f||typeof v!=='number'||!Number.isFinite(v)||v<f.min||v>f.max)bad()}
  }
  if(branch.counterBattery!==undefined&&(branch.counterBattery!==true||value.mode!=='battalion'||value.commander.startsWith('brigadier')||branch.when!=='gun_seen'||branch.action!=='attack'))bad()
  if(branch.observeSeconds!==undefined&&(value.commander.startsWith('brigadier')||branch.action!=='scout'||!Number.isInteger(branch.observeSeconds)||branch.observeSeconds<1||branch.observeSeconds>15))bad()
 }
 const settings:Record<string,number>={}
 if(!value.settings||typeof value.settings!=='object'||Array.isArray(value.settings))bad()
 for(const [k,v] of Object.entries(value.settings)){const f=(presets.fields as any)[k];if(!f||typeof v!=='number'||!Number.isFinite(v)||v<f.min||v>f.max)bad();settings[k]=Math.round(v as number)}
 return {...value,name:value.name.trim(),settings,branches:value.branches.map((b:TacticalBranch)=>({...b,...(b.settings?{settings:Object.fromEntries(Object.entries(b.settings).map(([k,v])=>[k,Math.round(v as number)]))}:{})}))}
}
/** Plans produced by Academy search and installed only through a full accepted proof. */
export const LEARNED_PLAN_PREFIX='academy-search:'
export const learnedTacticalPlan=(p:TacticalPlan)=>p.source==='review'&&!!p.basedOn?.startsWith(LEARNED_PLAN_PREFIX)
export function tacticTuning(base:EnemyTuning,plans:TacticalPlan[]|undefined,commander:TacticalCommander,mode:TacticalMode):EnemyTuning {
 // A learned plan (accepted patch) supersedes the assigned plan for its map.
 // Without learned plans this is exactly the historical selection.
 const learned=(base.tacticalPlans??[]).filter(p=>learnedTacticalPlan(p)&&p.commander===commander)
 const chosen=(plans??[]).filter(p=>p.commander===commander&&p.mode===mode&&p.status==='assigned'&&!learned.some(l=>l.mode===p.mode&&l.mapId===p.mapId))
 if(!learned.length)return chosen.length?{...base,tacticalPlans:chosen}:base
 return {...base,tacticalPlans:[...chosen,...learned]}
}
/** Value of a conditional field under the active branch; an absent branch
 * value inherits the global one. Plans without conditional values therefore
 * reproduce the global behavior exactly. */
export function resolveField<T extends Partial<EnemyTuning>|undefined>(tuning:T,field:ConditionalField,branch?:Pick<TacticalBranch,'settings'>):T extends EnemyTuning?number:number|undefined{
 const value=branch?.settings?.[field]
 return (value!==undefined?value:tuning?.[field]) as T extends EnemyTuning?number:number|undefined
}
/** A trial baseline: the commander's assigned plans, superseded per map by its learned plans. */
export function withLearnedPlans(assigned:readonly TacticalPlan[],current?:readonly TacticalPlan[]):TacticalPlan[]{
 const learned=(current??[]).filter(learnedTacticalPlan)
 return [...assigned.filter(p=>!learned.some(l=>l.commander===p.commander&&l.mode===p.mode&&l.mapId===p.mapId)),...learned]
}
