import type { MapArtProgress } from './mapArt'

const profile='flare-2.6-high-1024x2048-v181-refined-v1'
const minute=60_000
const maxSamples=16
type Sample={key:string; durationMs:number}
const slot=(owner:string)=>'workshop-art-timing/'+encodeURIComponent(owner)+'/'+profile
const validDuration=(value:unknown):value is number=>
  typeof value==='number' && Number.isSafeInteger(value) && value>0 && value<=10*24*60*minute

function readSamples(owner:string):Sample[] {
  try {
    const rows:unknown=JSON.parse(localStorage.getItem(slot(owner))??'[]')
    if(!Array.isArray(rows))return []
    return rows.slice(-maxSamples).filter((row):row is Sample=>
      typeof row?.key==='string' && /^[a-f0-9]{64}$/.test(row.key) && validDuration(row.durationMs))
  } catch {return []}
}

export function mapArtTimingHistory(owner:string):number[] {
  return readSamples(owner).map(row=>row.durationMs)
}

// Record only confirmed provider processing durations for the current image profile.
// Reopening a finished map hours later must yield the same sample.
export function recordMapArtTiming(owner:string,key:string,response:Response):void {
  if(response.headers.get('x-map-art-timing-profile')!==profile || !/^[a-f0-9]{64}$/.test(key))return
  const durationMs=Number(response.headers.get('x-map-art-duration-ms'))
  if(!validDuration(durationMs))return
  const rows=readSamples(owner)
  if(rows.some(row=>row.key===key))return
  rows.push({key,durationMs})
  try {localStorage.setItem(slot(owner),JSON.stringify(rows.slice(-maxSamples)))} catch { /* Optional on restricted devices. */ }
}

type Times = MapArtProgress & {
  timingSamples?: readonly number[]
  providerState?:'queued'|'processing'|'drawing'|'completed'
  providerStartedAt?:number
  providerCheckedAt?:number
  downloadStartedAt?:number
}
type Estimate={value:string; detail:string}

// Round empirical ranges outwards. Avoid second-by-second precision for inference
// from a small set of completed maps.
function rangeText(low:number,high:number):string {
  if(high>=2*minute){
    const a=Math.floor(low/minute),b=Math.ceil(high/minute)
    return a===0 || a===b?'До '+b+' мин':a+'–'+b+' мин'
  }
  const a=Math.floor(low/15_000)*15,b=Math.max(15,Math.ceil(high/15_000)*15)
  return a===0 || a===b?'До '+b+' с':a+'–'+b+' с'
}
export function estimateMapArtTime(progress:Times,now=Date.now()):Estimate {
  if(progress.stage==='ready')return {value:'Готово',detail:'Изображение получено.'}
  if(progress.stage==='reconnecting')return {value:'Связь прервана',detail:'Обновим оценку после ответа генератора.'}
  if(progress.stage==='downloading'){
    const received=progress.receivedBytes??0,total=progress.totalBytes??0
    if(total>0 && received>=total)return {value:'Проверяем файл',detail:'Все данные изображения получены.'}
    const measuredAt=progress.lastContactAt??0
    const span=measuredAt-(progress.downloadStartedAt??measuredAt)
    if(received>0 && total>received && span>=1000 && now-measuredAt<=5000){
      const remaining=(total-received)*span/received
      const value=remaining>=minute?'Около '+Math.ceil(remaining/minute)+' мин'
        :remaining<=5000?'До 5 с':'Около '+Math.ceil(remaining/5000)*5+' с'
      return {value,detail:'По скорости получения файла на этом устройстве.'}
    }
    return {value:'Получаем файл',detail:total?'Измеряем скорость загрузки.':'Сервер передаёт изображение без общего размера.'}
  }
  if(progress.stage==='saving'||progress.providerState==='completed')
    return {value:'Карта нарисована',detail:'Осталось сохранить и передать файл.'}
  if(progress.stage==='preparing'||progress.stage==='submitting')
    return {value:'До запуска',detail:'Оценка появится после ответа генератора.'}
  if(!progress.providerCheckedAt || now-progress.providerCheckedAt>45_000)
    return {value:'Ожидаем ответ',detail:'Нужен свежий статус задания от генератора.'}

  const elapsed=Math.max(0,now-(progress.providerStartedAt??progress.startedAt))
  const times=(progress.timingSamples??[]).filter(validDuration).sort((a,b)=>a-b)
  if(times.length>=3){
    const shortest=times[0],longest=times[times.length-1]
    const detail='По времени генерации последних карт с тем же качеством и размером ('+times.length+').'
    if(elapsed>=longest)return {value:'Дольше обычного',detail:'Задание длится дольше всех '+times.length+' предыдущих. Новый срок пока неизвестен.'}
    return {value:rangeText(Math.max(0,shortest-elapsed),longest-elapsed),detail}
  }
  if(progress.providerState==='queued'||progress.stage==='queued')
    return {value:'В очереди',detail:'Генератор ещё не сообщил время начала.'}
  // The provider gives a general workload guideline, not a deadline for this task:
  // https://developers.openai.com/api/docs/guides/image-generation#limitations
  if(elapsed>=2*minute)
    return {value:'Дольше ориентира',detail:'Прошло больше 2 минут. Генератор пока не сообщил срок завершения.'}
  return {value:rangeText(0,2*minute-elapsed),detail:'Оценка по общему ориентиру OpenAI для сложных изображений — около 2 минут на весь запрос. Карта может занять больше времени.'}
}
