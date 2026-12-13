import {lessonContract} from '../game/academy/lesson-contract'
import {playerLessonChecks,playerObjective,type AcademyPlayerGame} from '../game/academy/player-runtime'
import {escapeHtml as esc} from './commandUi'
export function academyPlayerBriefing(run:AcademyPlayerGame):string{
 if(run.mode!=='lesson')return `<p>${esc(playerObjective(run))}</p>`
 const c=lessonContract(run.kind!,run.edition),cp=run.runtime?.scenario,target=cp?.skill?.target
 const coord=(p:{x:number;y:number})=>String.fromCharCode(65+Math.round(p.x))+(Math.round(p.y)+1)
 const scout=cp?.game.outposts.find(p=>p.side==='red'&&p.ready&&p.troops>=12&&p.troops<=28)
 const steps=run.kind==='skill-01'?[
  `Найдите жёлтую метку ${target?coord(target):''}. Сначала основные силы должны оставаться вне её района (радиус 2 клетки).`,
  `Выделите 25% ${scout?'из своей группы в '+coord(scout):'из группы в 12–28 бойцов'}: получится разведгруппа из 3–7 бойцов. Отправьте её к метке.`,
  'Дождитесь, пока именно разведчик увидит клетку цели. Его отметку наблюдения можно проверить здесь через меню боя.',
  'После разведки проведите в район метки не менее 12 бойцов. Хотя бы один боец разведгруппы должен дожить до их подхода. Сохраните своё орудие до конца упражнения.'
 ]:[c.instructions,c.criterion]
 return `<h3>${esc(c.title)}</h3><p>${esc(c.purpose)}</p><p><strong>${target?'Цель на карте: '+esc(coord(target))+' · жёлтая метка. ':''}${cp?.objectiveBattle?'До настоящего исхода боя.':'Проверка через 60 игровых секунд. Открытое задание ставит игру на паузу.'}</strong></p>${run.edition?`<p><strong>Указания Академии:</strong> ${esc(c.instructions)}</p>`:''}<ol>${steps.map(s=>`<li>${esc(s)}</li>`).join('')}</ol><h3>Что выполнено сейчас</h3><ul>${playerLessonChecks(run).map(c=>`<li>${c.met?'✓':'○'} ${esc(c.label)}</li>`).join('')}</ul><details><summary>Точные определения</summary><p>${esc(c.definitions)}</p><p>${esc(c.common)}</p></details><p>Вернуться к условиям: меню боя → «Задача».</p>`
}
