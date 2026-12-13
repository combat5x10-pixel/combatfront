import { localeTag } from '../../i18n'
import {curriculumSkill,legacyLesson} from './curriculum'
import type {LessonKind,TrialMetric,Verification} from './domain'

type Pair={holdout:boolean;before:TrialMetric;after:TrialMetric}
const n=(value:number)=>Number.isFinite(value)?value.toLocaleString(localeTag(),{maximumFractionDigits:1}):'нет данных'
const formulas:Record<import('./curriculum').LegacyLessonKind,string>={
 rear:'70 × оставшаяся прочность орудия / 9 + 30 × доля обстрелов, от которых удалось уйти. При потере орудия — 0.',
 flank:'До 60 за время без прорыва в тыл + до 25 за прочность орудия + до 15 за потери противника (порог 40). При потере орудия — 0.',
 concentration:'До 45 за силы, продвинувшиеся вперёд (порог 35) + до 40 за потери противника (порог 40) + до 15 за долю сохранённых своих сил. При потере орудия — 0.',
 recon:'До 55 за разведанные клетки (порог 60) + до 30 за продвинувшиеся силы (порог 25) + до 15 за долю сохранённых своих сил. При потере орудия — 0.',
}
export function taskScoreFormula(kind?:LessonKind):string{
 return kind?(curriculumSkill(kind)?'100 — все обязательные условия эпизода выполнены; 0 — хотя бы одно не подтверждено. Среднее по эпизодам — доля зачтённых задач, не процент побед. '+curriculumSkill(kind)!.criterion:formulas[legacyLesson(kind)]):'В этой старой записи не сохранён вид упражнения; восстановить формулу именно этой оценки нельзя.'
}
function taskMean(rows:Pair[]|undefined,metric:TrialMetric,side:'before'|'after',key:string):number|undefined{
 const values=rows?.filter(r=>r.holdout).map(r=>(r[side].task as unknown as Record<string,number>|undefined)?.[key]).filter((v):v is number=>typeof v==='number'&&Number.isFinite(v))
 if(values?.length)return values.reduce((a,b)=>a+b,0)/values.length
 return (metric.task as unknown as Record<string,number>|undefined)?.[key]
}
/** A failed candidate is not a loss of skill. Explain the retained paired
 * experiment, separating observable outcomes from its diagnostic index. */
export function verificationExplanation(v:Verification,rows?:Pair[]){
 const {before,after}=v.holdout,kind=v.target?.kind??before.task?.kind??rows?.find(r=>r.before.task)?.before.task?.kind
 const count=before.scenarios||rows?.filter(r=>r.holdout).length||0
 const facts:Array<{label:string;before:string;after:string}>=[
  {label:'Победы в контрольных эпизодах',before:`${before.won} из ${count}`,after:`${after.won} из ${after.scenarios||count}`},
  {label:'Поражения',before:String(before.defeats),after:String(after.defeats)},
  {label:'Потери орудия',before:String(before.gunLost),after:String(after.gunLost)},
  {label:'Средняя прочность орудия',before:`${n(before.gunHp)} из 9`,after:`${n(after.gunHp)} из 9`},
 ]
 const losses=v.comparableLosses?.holdout
 if(losses?.pairs)facts.push({label:`Потери войск при одинаковом исходе (${losses.pairs} пар)`,before:n(losses.before),after:n(losses.after)})
 else if(!losses)facts.push({label:'Средние потери войск',before:n(before.losses),after:n(after.losses)})
 const raw:Record<import('./curriculum').LegacyLessonKind,Array<[string,string,string]>>={
  rear:[['successfulEvasions','Успешные уходы из-под огня, в среднем',''],['incomingShells','Обстрелы в упражнении, в среднем','']],
  flank:[['breachSeconds','Противник в тылу, в среднем',' с']],
  concentration:[['forwardTroops','Силы на переднем рубеже, в среднем',''],['enemyLosses','Потери противника, в среднем','']],
  recon:[['observedCells','Разведанные клетки, в среднем',''],['forwardTroops','Силы на переднем рубеже, в среднем','']],
 }
 for(const [key,label,unit] of kind?raw[legacyLesson(kind)]:[]){const b=taskMean(rows,before,'before',key),a=taskMean(rows,after,'after',key);if(b!==undefined&&a!==undefined)facts.push({label,before:n(b)+unit,after:n(a)+unit})}
 if(v.comparableVictoryTime?.pairs)facts.push({label:`Время до победы (${v.comparableVictoryTime.pairs} одинаковых задач)`,before:`${n(v.comparableVictoryTime.before)} с`,after:`${n(v.comparableVictoryTime.after)} с`})
 if(v.fullBattles){
  const full=v.fullBattles
  facts.push({label:`Победы в полных контрольных боях (${full.pairs} пар)`,before:String(full.before.won),after:String(full.after.won)})
  facts.push({label:'Поражения в полных контрольных боях',before:String(full.before.defeats),after:String(full.after.defeats)})
  if(full.comparableVictoryTime.pairs)facts.push({label:'Время до победы в сопоставимых полных боях',before:`${n(full.comparableVictoryTime.before)} с`,after:`${n(full.comparableVictoryTime.after)} с`})
 }
 if(kind&&curriculumSkill(kind)&&rows){
  const completed=(side:'before'|'after')=>rows.filter(r=>r.holdout&&r[side].task?.skill?.fulfilled).length
  facts.unshift({label:'Эпизоды с подтверждённым достижением цели',before:`${completed('before')} из ${count}`,after:`${completed('after')} из ${count}`})
 }
 const delta=after.score-before.score
 return {
  headline:v.accepted?(v.alreadyCompetent?'Исходный навык подтверждён':'Новый приём прошёл проверку'):'Новый приём не принят',
  summary:`Сравнили прежний и пробный способ на ${v.pairs} одинаковых заданиях. В независимом контроле — ${count} пар. ${v.accepted?'Кандидат выполнил критерии проверки.':'Прежнее поведение сохранено: неудачный опыт не делает комбата слабее.'}`,
  facts,
  score:{label:'Внутренний показатель выполнения задачи',before:n(before.score),after:n(after.score),delta:`${delta>0?'+':''}${n(delta)} пункта`,
   explanation:kind&&curriculumSkill(kind)?'Зачёт эпизода требует всех обязательных событий и достижения цели. Среднее показывает долю зачтённых задач; это не процент побед. Дополнительно проверяются потери и прежние навыки.':'Шкала 0–100 выбрана для удобства сравнения одинаковых упражнений: сумма весов равна 100. Это не рейтинг комбата, не процент побед и не оценка игрока. «До» — прежний способ, «после» — пробный. Снижение означает, что пробный способ хуже выполнил эту задачу. По одному числу урок не принимается.',formula:taskScoreFormula(kind)},
  decision:v.reason,
  safeguards:v.regression?Object.entries(v.regression).map(([kind,result])=>({kind,pairs:result?.pairs??0,safe:result?.safe===true})):[],
  playerAction:'Игрок задаёт комбата и вопрос для отработки, изучает сравнение и выбирает соперника. Баллы вручную не меняются. Академия принимает приём только после независимого контроля без роста поражений и потерь орудия; выбранная сложность боя с игроком не снижает сложность обучения.',
 }
}
