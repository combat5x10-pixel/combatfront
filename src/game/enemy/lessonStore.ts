import {auth} from '../../firebase/config'
import {brigadeApi} from '../brigade/network'
import {normalizeLessonMemory,type LessonMemory,type LessonSnapshot} from '../../../shared/ai-lessons.mjs'
import {aiLessonsFromMemory,fullDoctrineReview,learnFromReview,newerLessonMemory,type AiLessonItem} from '../doctrine/lessons'
import type {BattleRecord,ReplayRecording} from '../../types'

/** Lesson memory of the training commander («Учебный комбат», lessonRules:1).
 * The copy on this device lives in localStorage per account; the server copy
 * is the optional `lessons` field of the D1 enemy profile (same place as the
 * commander's chat-tuned settings). The copy with more learned battles wins.
 * No Firebase node is involved. */
const key=(owner=auth.currentUser?.uid)=>`combat-ai-lessons:${owner??'local'}`

export function localAiLessons(owner=auth.currentUser?.uid):LessonMemory|undefined {
  try{const raw=localStorage.getItem(key(owner));return raw?normalizeLessonMemory(JSON.parse(raw)):undefined}catch{return undefined}
}
function storeLocal(memory:LessonMemory,owner=auth.currentUser?.uid):void {
  try{localStorage.setItem(key(owner),JSON.stringify(memory))}catch{/* Private mode or full storage: the server copy remains. */}
}

/** The lessons to give the next battle's controller: the newer of the device
 * copy and the server copy that came with the enemy profile. */
export function aiLessonSnapshot(serverCopy?:LessonMemory|null):LessonSnapshot {
  const memory=newerLessonMemory(localAiLessons(),serverCopy)
  if(memory&&serverCopy!==undefined&&memory!==serverCopy)storeLocal(memory)
  return {...(memory?.strengths??{})}
}

/** Learn from a finished battle against the training commander. Runs once per
 * battle id, after the battle (never in the simulation tick). The server copy
 * is updated in the background; a failure keeps the device copy. */
export function learnAiLessons(record:BattleRecord,recording:ReplayRecording):{before:LessonSnapshot;after:LessonSnapshot;learned:boolean}|null {
  const owner=auth.currentUser?.uid
  const recorded=recording.aiLessons
  if(!recorded)return null
  const review=fullDoctrineReview(recording,record)
  if(!review)return null
  const result=learnFromReview(localAiLessons(owner),{id:record.id,at:record.finishedAt||Date.now(),review,before:recorded.before})
  if(!result.learned)return result
  storeLocal(result.memory,owner)
  if(owner)void brigadeApi<{lessons:LessonMemory;stored:boolean}>('enemy-lessons',{lessons:result.memory}).then(reply=>{
    if(auth.currentUser?.uid!==owner)return
    const newer=newerLessonMemory(localAiLessons(owner),reply.lessons);if(newer)storeLocal(newer,owner)
  }).catch(()=>{/* Offline or an older server: the device copy is sent after the next battle. */})
  return result
}

/** Report items of a battle from the stored memory (saved reports without the recording). */
export function storedAiLessons(battleId:string):{items:AiLessonItem[];before:LessonSnapshot}|null {
  const memory=localAiLessons(),items=aiLessonsFromMemory(memory,battleId)
  const battle=memory?.battles.find(b=>b.id===battleId)
  return items&&battle?{items,before:battle.before}:null
}
