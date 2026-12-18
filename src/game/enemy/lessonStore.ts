import {auth} from '../../firebase/config'
import {brigadeApi} from '../brigade/network'
import {normalizeLessonMemory,normalizeLessonSnapshot,worstMarks,type LessonMemory,type LessonRule,type LessonSnapshot} from '../../../shared/ai-lessons.mjs'
import {mergeLessonLayers,schoolSnapshot,type PublicSchool} from '../../../shared/ai-school.mjs'
import {aiFindings,aiLessonsFromMemory,fullDoctrineReview,learnFromReview,newerLessonMemory,type AiLessonItem} from '../doctrine/lessons'
import type {AiLessonsSchool,BattleRecord,ReplayRecording} from '../../types'

/** Lesson memory of the training commander («Учебный комбат», lessonRules:1).
 * The copy on this device lives in localStorage per account; the server copy
 * is the optional `lessons` field of the D1 enemy profile (same place as the
 * commander's chat-tuned settings). The copy with more learned battles wins.
 * No Firebase node is involved.
 *
 * The Academy's school (ai-school:1, owner decision of 18 December 2026) is
 * the shared floor: the controller gets max(school, personal) per rule. The
 * device keeps the last school it saw (`combat-ai-school:{uid}`) and, per
 * battle, the school part of its snapshot for the report. After a battle the
 * AI side's marks (never strengths) are reported to the Academy as evidence. */
const key=(owner=auth.currentUser?.uid)=>`combat-ai-lessons:${owner??'local'}`
const schoolKey=(owner=auth.currentUser?.uid)=>`combat-ai-school:${owner??'local'}`
const battlesKey=(owner=auth.currentUser?.uid)=>`combat-ai-school-battles:${owner??'local'}`

export function localAiLessons(owner=auth.currentUser?.uid):LessonMemory|undefined {
  try{const raw=localStorage.getItem(key(owner));return raw?normalizeLessonMemory(JSON.parse(raw)):undefined}catch{return undefined}
}
function storeLocal(memory:LessonMemory,owner=auth.currentUser?.uid):void {
  try{localStorage.setItem(key(owner),JSON.stringify(memory))}catch{/* Private mode or full storage: the server copy remains. */}
}

/** The last school view this device received (may be absent offline). */
export function localAiSchool(owner=auth.currentUser?.uid):PublicSchool|undefined {
  try{const raw=localStorage.getItem(schoolKey(owner));const v=raw?JSON.parse(raw):undefined;return v?.revision===1?v:undefined}catch{return undefined}
}
function storeSchool(school:PublicSchool|null|undefined,owner=auth.currentUser?.uid):void {
  if(!school||school.revision!==1)return
  try{localStorage.setItem(schoolKey(owner),JSON.stringify(school))}catch{/* The next battle asks the server again. */}
}
/** Fetch the Academy's school for a new training battle; on failure the device copy. */
export async function loadAiSchool():Promise<PublicSchool|undefined> {
  const owner=auth.currentUser?.uid
  try{const reply=await brigadeApi<{available:boolean;school:PublicSchool}>('ai-school',undefined,4000);if(auth.currentUser?.uid===owner&&reply.available)storeSchool(reply.school,owner);return reply.available?reply.school:localAiSchool(owner)}
  catch{return localAiSchool(owner)}
}

/** The school part of a controller snapshot, recorded with the battle. */
export function schoolPart(school:PublicSchool|undefined):AiLessonsSchool|undefined {
  if(!school)return undefined
  const lessons=Object.fromEntries(Object.entries(school.lessons??{}).map(([rule,l])=>[rule,{strength:l!.strength,adoptedAt:l!.adoptedAt,...(l!.check?{pairs:l!.check.pairs,violationsOn:l!.check.violationsOn,violationsOff:l!.check.violationsOff}:{})}]))
  const checking=Object.entries(school.candidates??{}).filter(([,c])=>c?.state==='queued'||c?.state==='checking').map(([rule])=>rule as LessonRule)
  return {version:school.version,lessons,...(checking.length?{checking}:{})} as AiLessonsSchool
}

/** The lessons to give the next battle's controller: max(school, personal),
 * the personal part being the newer of the device and server copies. */
export function aiLessonSnapshot(serverCopy?:LessonMemory|null,school?:PublicSchool):LessonSnapshot {
  const memory=newerLessonMemory(localAiLessons(),serverCopy)
  if(memory&&serverCopy!==undefined&&memory!==serverCopy)storeLocal(memory)
  return mergeLessonLayers(schoolSnapshot(school),memory?.strengths)
}

function rememberBattleSchool(battleId:string,school:AiLessonsSchool,owner=auth.currentUser?.uid):void {
  try{
    const raw=localStorage.getItem(battlesKey(owner)),all=(raw?JSON.parse(raw):[]) as Array<[string,AiLessonsSchool]>
    localStorage.setItem(battlesKey(owner),JSON.stringify([...all.filter(([id])=>id!==battleId),[battleId,school]].slice(-30)))
  }catch{/* The report then shows personal lessons only. */}
}
export function battleSchool(battleId:string,owner=auth.currentUser?.uid):AiLessonsSchool|undefined {
  try{const raw=localStorage.getItem(battlesKey(owner));return ((raw?JSON.parse(raw):[]) as Array<[string,AiLessonsSchool]>).find(([id])=>id===battleId)?.[1]}catch{return undefined}
}
const schoolStrengths=(school:AiLessonsSchool|undefined):LessonSnapshot=>normalizeLessonSnapshot(Object.fromEntries(Object.entries(school?.lessons??{}).map(([rule,l])=>[rule,l?.strength])))

/** Learn from a finished battle against the training commander. Runs once per
 * battle id, after the battle (never in the simulation tick). The server copy
 * is updated in the background; a failure keeps the device copy. The marks
 * also go to the Academy as client evidence for the school. */
export function learnAiLessons(record:BattleRecord,recording:ReplayRecording):{before:LessonSnapshot;after:LessonSnapshot;learned:boolean}|null {
  const owner=auth.currentUser?.uid
  const recorded=recording.aiLessons
  if(!recorded)return null
  const review=fullDoctrineReview(recording,record)
  if(!review)return null
  const result=learnFromReview(localAiLessons(owner),{id:record.id,at:record.finishedAt||Date.now(),review,before:recorded.before})
  if(!result.learned)return result
  storeLocal(result.memory,owner)
  if(recorded.school)rememberBattleSchool(record.id,recorded.school,owner)
  if(owner)void brigadeApi<{lessons:LessonMemory;stored:boolean}>('enemy-lessons',{lessons:result.memory}).then(reply=>{
    if(auth.currentUser?.uid!==owner)return
    const newer=newerLessonMemory(localAiLessons(owner),reply.lessons);if(newer)storeLocal(newer,owner)
  }).catch(()=>{/* Offline or an older server: the device copy is sent after the next battle. */})
  const marks=worstMarks(aiFindings(review))
  if(owner&&Object.keys(marks).length&&/^[\w:.\-]{1,120}$/.test(record.id))void brigadeApi<{accepted:boolean;school?:PublicSchool}>('ai-school',{action:'evidence',battle:record.id,commander:'training',marks}).then(reply=>{
    if(auth.currentUser===null||auth.currentUser.uid!==owner)return
    if(reply.school)storeSchool(reply.school,owner)
  }).catch(()=>{/* Evidence is optional; the personal lesson is already kept. */})
  return {...result,after:mergeLessonLayers(schoolStrengths(recorded.school),result.after)}
}

/** Report items of a battle from the stored memory (saved reports without the recording). */
export function storedAiLessons(battleId:string):{items:AiLessonItem[];before:LessonSnapshot;school?:AiLessonsSchool}|null {
  const memory=localAiLessons(),school=battleSchool(battleId)
  const battle=memory?.battles.find(b=>b.id===battleId)
  if(!memory||!battle)return null
  const items=aiLessonsFromMemory(school?{...memory,battles:memory.battles.map(b=>b.id===battleId?{...b,after:mergeLessonLayers(schoolStrengths(school),b.after)}:b)}:memory,battleId)
  return items?{items,before:battle.before,...(school?{school}:{})}:null
}
