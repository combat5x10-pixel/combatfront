import type { Side } from '../../core/types'
import type { BrigadeRecording } from './debrief'
import {unpackRecording,type RecordingParts} from './recording-parts'

const DATABASE = 'combat-brigade-replays'
const timeoutMs = 8_000

export interface BrigadeArchiveMeta {
  id: string
  ownerId: string
  finishedAt: number
  side: Side
  nickname: string
  title: string
  count: number
  durationSeconds: number
  live: number
  casualties: number
  recordingBytes: number
}
export interface BrigadeArchiveEntry extends BrigadeArchiveMeta { recording: BrigadeRecording }

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Локальный архив недоступен в этом браузере')); return }
    let settled = false
    const fail = (error: unknown) => { if (!settled) { settled = true; clearTimeout(timer); reject(error) } }
    const timer = setTimeout(() => fail(new Error('Архив не ответил вовремя')), timeoutMs)
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('recordings')) db.createObjectStore('recordings')
      if (!db.objectStoreNames.contains('metadata')) db.createObjectStore('metadata')
    }
    request.onblocked = () => fail(new Error('Закройте старую вкладку игры, чтобы открыть архив'))
    request.onerror = () => fail(request.error ?? new Error('Не удалось открыть архив'))
    request.onsuccess = () => {
      if (settled) { request.result.close(); return }
      settled = true; clearTimeout(timer); request.result.onversionchange = () => request.result.close(); resolve(request.result)
    }
  })
}

async function transaction<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction, result: (value: T) => void) => void): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode)
      let value: T, settled = false
      const finish = (error?: unknown) => {
        if (settled) return; settled = true; clearTimeout(timer)
        if (error) reject(error); else resolve(value)
      }
      const timer = setTimeout(() => { try { tx.abort() } catch { /* Already completed. */ }; finish(new Error('Архив не завершил операцию вовремя')) }, timeoutMs)
      tx.oncomplete = () => finish()
      tx.onerror = tx.onabort = () => finish(tx.error ?? new Error('Не удалось сохранить повтор'))
      try { run(tx, next => { value = next }) } catch (error) { try { tx.abort() } catch { /* No transaction to abort. */ }; finish(error) }
    })
  } finally { db.close() }
}

const key = (owner: string, id: string) => `${owner}:${id}`

/** Device archive, separate from the single-map ReplayRecording format. Errors are visible to the caller. */
export function brigadeArchiveMeta(ownerId:string, recording:BrigadeRecording, side:Side, nickname:string, parts:RecordingParts, finishedAt:number):BrigadeArchiveMeta{
  const id=recording.archiveId
  return {id,ownerId,side,nickname,finishedAt,count:recording.config.count,
    durationSeconds:recording.durationSeconds,title:recording.winner==='draw'?'НИЧЬЯ':recording.winner===side?'ПОБЕДА':recording.winner?'ПОРАЖЕНИЕ':'БОЙ ПРЕРВАН',
    live:recording.sectors[side].reduce((n,s)=>n+s.live,0),casualties:recording.sectors[side].reduce((n,s)=>n+s.casualties,0),
    recordingBytes:[parts.header,...parts.frames,...parts.events].reduce((n,b)=>n+b.size,0)}
}
export async function saveBrigadeArchive(meta:BrigadeArchiveMeta,parts:RecordingParts):Promise<void>{
  const {ownerId,id}=meta
  await transaction<void>(['recordings','metadata'],'readwrite',tx=>{
    tx.objectStore('recordings').put({...meta,parts},key(ownerId,id))
    tx.objectStore('metadata').put(meta,key(ownerId,id))
  })
}

export async function listBrigadeArchives(ownerId: string): Promise<BrigadeArchiveMeta[]> {
  return transaction(['metadata'], 'readonly', (tx, result) => {
    const request = tx.objectStore('metadata').getAll()
    request.onsuccess = () => result((request.result as BrigadeArchiveMeta[]).filter(m => m.ownerId === ownerId).sort((a, b) => b.finishedAt - a.finishedAt))
  })
}

export async function loadBrigadeArchive(ownerId: string, id: string): Promise<BrigadeArchiveEntry | null> {
  type Stored=BrigadeArchiveMeta&{recording?:BrigadeRecording;parts?:RecordingParts}
  const entry=await transaction<Stored|null>(['recordings'],'readonly',(tx,result)=>{
    const request=tx.objectStore('recordings').get(key(ownerId,id))
    request.onsuccess=()=>result(request.result??null)
  })
  if(!entry||entry.ownerId!==ownerId)return null
  const {parts,...meta}=entry
  const recording=parts?.format===2?await unpackRecording(parts):entry.recording
  return recording&&(recording.revision===1||recording.revision===2)?{...meta,recording}:null
}
export async function deleteBrigadeArchive(ownerId: string, id: string): Promise<void> {
  return transaction(['recordings', 'metadata'], 'readwrite', tx => {
    tx.objectStore('recordings').delete(key(ownerId, id)); tx.objectStore('metadata').delete(key(ownerId, id))
  })
}
