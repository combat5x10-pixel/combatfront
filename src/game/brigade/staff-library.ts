import {auth} from '../../firebase/config'
import {getTrainingRecords} from '../../firebase/training'
import {battleRecords,getCombatProfile} from '../../firebase/battles'
import {getReplayWithSource} from '../../firebase/replays'
import {getMapDefinition} from '../../core/maps/catalog'
import {buildEnemyBattleReport,type EnemyBattleReport} from '../enemy/battle-report'
import {availableStaffReports,readStaffReport} from './report-access'
import {saveStaffReport,type StaffReport} from './reports'
import {mergeReportItems,type StaffReportItem} from './report-selection'
import type {BattleRecord} from '../../types'
import {buildBattleStrengthTimeline,compactStrengthTimeline} from '../strengthTimeline'
export {asksForLatestReport} from './report-selection'
export const staffReportMode=(report:Pick<StaffReport,'count'>)=>report.count===1?'Комбат':'Комбриг'
const item=(r:BattleRecord):StaffReportItem=>({id:r.id,title:`${getMapDefinition(r.mapId).name} · ${r.outcome==='victory'?'Победа игрока':r.outcome==='defeat'?'Поражение игрока':'Ничья'}`,count:1,side:r.side,finishedAt:r.finishedAt,durationSeconds:r.durationSeconds})
const checkOwner=(owner:string)=>{if((auth.currentUser?.uid??'local')!==owner)throw Object.assign(new Error('Аккаунт изменился. Откройте чат заново.'),{status:401})}
export async function availableTeachingReports(owner:string):Promise<StaffReportItem[]>{
 checkOwner(owner)
 const results=await Promise.allSettled([availableStaffReports(owner,true),getTrainingRecords().then(r=>r.map(item)),getCombatProfile().then(p=>battleRecords(p).map(item))])
 checkOwner(owner)
 if(results.every(r=>r.status==='rejected'))throw new Error('Не удалось загрузить отчёты. Повторите попытку.')
 return results.reduce<StaffReportItem[]>((all,r)=>r.status==='fulfilled'?mergeReportItems(all,r.value):all,[])
}
export async function readTeachingReport(owner:string,id:string):Promise<StaffReport>{
 checkOwner(owner)
 let saved:StaffReport|undefined
 try{saved=await readStaffReport(owner,id);checkOwner(owner)}catch(error){
  checkOwner(owner)
  if((error as {status?:number}|null)?.status!==404)throw error
 }
 if(saved){
  if(saved.strengthTimeline||saved.battleMode!=='battalion')return saved
  const battle=(saved as EnemyBattleReport).battle
  let loaded
  try{loaded=await getReplayWithSource(id,battle.mode==='training'?'training':'online')}catch(error){
   checkOwner(owner)
   if((error as {status?:number}|null)?.status===401)throw error
   return saved
  }
  checkOwner(owner)
  if(!loaded.recording?.frames.length)return saved
  const enriched={...saved,strengthTimeline:compactStrengthTimeline(buildBattleStrengthTimeline(loaded.recording))}
  await saveStaffReport(enriched);checkOwner(owner)
  return enriched
 }
 const records=id.startsWith('TRAIN-')?await getTrainingRecords():battleRecords(await getCombatProfile())
 const record=records.find(r=>r.id===id)
 if(!record)throw new Error('Отчёт этого боя не найден в вашем архиве.')
 const loaded=await getReplayWithSource(id,record.mode==='training'?'training':'online')
 checkOwner(owner)
 return buildEnemyBattleReport(record,loaded.recording)
}
