import {commanderName,type AcademyState,type CommanderId} from './domain'
import type {AcademyVisualTrace} from './visual-trace'
export interface VisualChoice {startSeconds?:number;label:string;trace:AcademyVisualTrace;summary:string}
export interface VisualFilter {playerId?:string;lessonId?:string;commander?:CommanderId;tournamentId?:string;matchIndex?:number;benchmarkId?:string;startSeconds?:number}
export function academyVisualChoices(state:Pick<AcademyState,'jobs'|'benchmarks'|'tournaments'|'playerGames'>,filter:VisualFilter={}):VisualChoice[]{
 const choices:VisualChoice[]=[]
 const add=(label:string,trace:AcademyVisualTrace|undefined,summary:string)=>{if(trace?.ref&&trace.chunks>0)choices.push({label,trace,summary,...(typeof filter.startSeconds==='number'&&Number.isFinite(filter.startSeconds)&&filter.startSeconds>=0?{startSeconds:filter.startSeconds}:{})})}
 if(filter.playerId){for(const run of state.playerGames??[])if(run.id===filter.playerId)add('Ваша попытка',run.result?.visual??run.runtime?.scenario?.visual,run.result?.reason??'Сохранённый ход вашей попытки.');return choices}
 if(!filter.tournamentId&&!filter.benchmarkId)for(const [attempt,job] of state.jobs.filter(j=>(!filter.lessonId||j.lessonId===filter.lessonId)&&(!filter.commander||j.commander===filter.commander)).reverse().entries()){
  const cp=job.checkpoint;if(!cp)continue
  const verdict=cp.result?.accepted?'Изменение принято после контрольной серии.':cp.result?'Изменение не принято.':'Испытание не завершено; изменение ещё не принято.'
  const summary=`${commanderName(job.commander)} · ${verdict} Сравнивайте достижение задачи, потери и сохранность орудия. Совпадение маршрута с учебной схемой не является критерием.`
  const prefix=`Попытка ${attempt+1} · `
  const pairs=(rows:typeof cp.rows,label:string)=>rows.forEach((row,i)=>{const n=(v:number)=>Math.round(v*10)/10,comparison=` Потери войск: ${n(row.before.losses)} → ${n(row.after.losses)}. Прочность орудия: ${n(row.before.gunHp)} → ${n(row.after.gunHp)} из 9. ${row.after.task?.objective??''}`;for(const side of ['before','after'] as const)add(`${prefix}${label} ${i+1}${row.holdout?' · контроль':''} · ${side==='before'?'прежнее поведение':'пробное поведение'}`,row[side].visual,summary+` Обучаемый комбат — ${row.terminal?.[side]?.side==='blue'?'синие':'красные'}.`+comparison)})
  pairs(cp.rows,'Пара');for(const [kind,rows] of Object.entries(cp.regressionRows??{}))pairs(rows??[],`Сохранение навыка ${({rear:'тыла',flank:'фланга',concentration:'сосредоточения',recon:'разведки'} as Record<string,string>)[kind]}`)
  pairs(cp.fullBattleRows??[],'Полный бой')
  add(`${prefix}Текущая пара · прежнее поведение`,cp.pendingBefore?.visual,summary)
  add(`${prefix}Продолжается · ${cp.active?.side==='before'?'прежнее поведение':'пробное поведение'}`,cp.active?.scenario?.visual??cp.active?.battle?.visual,summary)
 }
 if(!filter.lessonId&&!filter.tournamentId)for(const run of state.benchmarks??[])if((!filter.benchmarkId||run.id===filter.benchmarkId)&&(!filter.commander||run.commander===filter.commander)){
  const summary=`${commanderName(run.commander)} · контрольное упражнение. Отдельный результат не подтверждает освоение урока.`
  run.results.forEach((r,i)=>add(`Упражнение ${i+1}`,r.metric.visual,summary));add('Текущее упражнение',run.checkpoint?.visual,summary)
 }
 if(!filter.lessonId&&!filter.benchmarkId)for(const run of state.tournaments??[])if(!filter.tournamentId||run.id===filter.tournamentId){
  for(const r of run.results)if((filter.matchIndex===undefined||r.fixture.index===filter.matchIndex)&&(!filter.commander||[r.fixture.blue,r.fixture.red].includes(filter.commander)))add(`Матч ${r.fixture.index+1} · ${commanderName(r.fixture.blue)} — ${commanderName(r.fixture.red)}`,r.visual?{...r.visual,outcome:r.visual.outcome??(r.winner&&r.endReason?{winner:r.winner,reason:r.endReason,seconds:r.seconds}:undefined)}:undefined,'Завершённый матч чемпионата. Победа в матче и освоение конкретного урока учитываются отдельно.')
  const cp=run.checkpoint;if(cp&&(filter.matchIndex===undefined||cp.fixture.index===filter.matchIndex))add(`Идёт матч ${cp.fixture.index+1} · ${commanderName(cp.fixture.blue)} — ${commanderName(cp.fixture.red)}`,cp.visual,'Сохранённый фрагмент продолжающегося боя. Победитель пока не определён.')
 }
 return choices
}
