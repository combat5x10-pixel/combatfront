import {tacticTuning} from '../game/tactics/domain'
import {explicitEnemyFields} from '../../shared/commander-settings.mjs'
import {experiencedTuning,type CommanderMemory} from './commander-memory'
import presets from './enemy-presets.json'
import type {TrainingDifficulty} from './training'
import {academyTuning,type AcademyOperational} from '../game/academy/domain'
export type EnemyNumericField=keyof typeof presets.levels.exam
export type EnemyTuning=typeof presets.levels.exam & {tacticalPlans?:import('../game/tactics/domain').TacticalPlan[];academySkills?:Partial<Record<import('../game/academy/curriculum').CurriculumSkillId,number>>}
export type EnemyMode='battalion'|'brigade'
export interface EnemyLevel {explicit?:{staff:Array<EnemyNumericField>;officers:Record<string,Array<EnemyNumericField>>};staff:EnemyTuning;officers:Record<string,Partial<EnemyTuning>>}
export interface EnemyProfile {academy?:AcademyOperational;memory?:Partial<Record<EnemyMode,CommanderMemory>>;revision:1;levels:Record<EnemyMode,Record<TrainingDifficulty,EnemyLevel>>
 /** Learned lessons of the training commander (lessonRules:1, shared/ai-lessons.mjs). */
 lessons?:import('../../shared/ai-lessons.mjs').LessonMemory}
export interface EnemyField {label:string;min:number;max:number;help:string;step?:number;scale?:number;unit?:string}
export const ENEMY_FIELDS:Record<EnemyNumericField,EnemyField>=presets.fields
export const ENEMY_OFFICERS=presets.officers
export const ENEMY_COMMANDER=presets.commander
export const TRAINING_COMMANDER_NAME='Учебный комбат'
export function trainingOpponentTuning(profile:EnemyProfile|undefined,difficulty:TrainingDifficulty):EnemyTuning {
 // This opponent owns the battalion channel settings. Academy profiles and
 // assignments are deliberately outside its identity and tuning namespace.
 return enemyTuning(profile && {revision:profile.revision,levels:profile.levels,memory:profile.memory},'battalion',difficulty)
}
export const enemyDefaults=(difficulty:TrainingDifficulty):EnemyTuning=>({...presets.levels[difficulty]})
export const enemyDecisionSeconds=(tuning:EnemyTuning,commander=false):number=>Math.max(.1,(commander?tuning.commanderDecisionMs:tuning.decisionMs)/1000)
export const enemyPlanning=(tuning:EnemyTuning):number=>Math.max(0,Math.min(3,Math.round(tuning.tacticalDepth)-1))
export function formatEnemyValue(key:EnemyNumericField,value:number):string{const f=ENEMY_FIELDS[key];return `${Number((value/(f.scale??1)).toFixed(3))}${f.unit?' '+f.unit:''}`}
export function defaultEnemyProfile():EnemyProfile{
 return {revision:1,levels:Object.fromEntries(['battalion','brigade'].map(mode=>[mode,Object.fromEntries(Object.entries(presets.levels).map(([id,staff])=>[id,{staff:{...staff},officers:{}}]))]))} as EnemyProfile
}
export function enemyTuning(profile:EnemyProfile|undefined,mode:EnemyMode,difficulty:TrainingDifficulty,officer?:number,learned=true,defenseRules:0|1|2=2):EnemyTuning{
 const level=profile?.levels?.[mode]?.[difficulty]
 const values={...enemyDefaults(difficulty),...level?.staff,...(officer===undefined?{}:level?.officers?.[officer])}
 delete values.academySkills
 for(const k of Object.keys(ENEMY_FIELDS) as Array<EnemyNumericField>){const range=ENEMY_FIELDS[k];values[k]=Math.round(Math.max(range.min,Math.min(range.max,Number.isFinite(values[k])?values[k]:presets.levels[difficulty][k])))}
 if(!learned)return values
 const result=profile?.academy&&officer!==undefined?academyTuning(values,profile.academy,`enemy:${officer}`,difficulty,defenseRules):experiencedTuning(values,profile?.memory?.[mode],officer),explicit=explicitEnemyFields(level,difficulty)
 for(const key of Object.keys(ENEMY_FIELDS) as Array<EnemyNumericField>){
  const personal=officer!==undefined&&level?.officers?.[officer]?.[key]!==undefined
  if(profile?.academy?.trainingAuthority!=='all'&&(personal?explicit.officers[officer!]?.includes(key):explicit.staff.includes(key)))result[key]=values[key]
 }
 return profile?.academy?.tacticalPlans?tacticTuning(result,profile.academy.tacticalPlans,officer===undefined?'brigadier-ai':`enemy:${officer}`,mode):result
}
export interface EnemyAdvice {district:number;posture:'hold'|'probe'|'attack'|'support';axis:number;depth:number;reason:string}
